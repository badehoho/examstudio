"""Bounded, read-only Excel formula subset for the bundled local workbook."""

import math
import operator
import posixpath
import re
import zlib
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile


class _FormulaError(ValueError):
    pass


_WORKBOOK = Path(__file__).resolve().parent / 'data' / 'nyc-film-permits.xlsx'
_NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
_ADDRESS = re.compile(r'\$?([A-Z]{1,3})\$?([1-9][0-9]{0,6})', re.ASCII | re.IGNORECASE)


def _address(text):
    match = _ADDRESS.fullmatch(text)
    if not match:
        raise _FormulaError('Expected an A1 cell reference.')
    col = 0
    for letter in match[1].upper():
        col = col * 26 + ord(letter) - ord('A') + 1
    row = int(match[2])
    if col > 16384 or row > 1048576:
        raise _FormulaError('Cell is outside the Excel grid.')
    return row, col


class _XmlInput:
    """Limit ZIP expansion and reject DTDs before XML parsing."""

    def __init__(self, archive, part, limit):
        info = archive.getinfo(part)
        if info.file_size > limit:
            raise _FormulaError('Workbook part exceeds the size limit.')
        self.stream = archive.open(info)
        self.tail = b''

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.stream.close()

    def read(self, size):
        chunk = self.stream.read(size)
        if b'\0' in chunk or b'<!DOCTYPE' in self.tail + chunk:
            raise _FormulaError('Unsupported workbook XML encoding or DTD.')
        self.tail = (self.tail + chunk)[-8:]
        return chunk


def _target(relation):
    target = relation.attrib['Target']
    if relation.get('TargetMode', 'Internal') != 'Internal' or any(c in target for c in ':\\?#'):
        raise _FormulaError('External workbook parts are not supported.')
    part = posixpath.normpath(target[1:] if target.startswith('/') else 'xl/' + target)
    if not part.startswith('xl/'):
        raise _FormulaError('Invalid workbook part.')
    return part


def _text(element):
    if element is None:
        return ''
    return ''.join(node.text or '' for node in element.findall(_NS + 't') +
                   element.findall(f'{_NS}r/{_NS}t'))


@dataclass(frozen=True)
class _CellError:
    message: str


def _cell_value(cell, strings):
    kind = cell.get('t', 'n')
    raw = cell.findtext(_NS + 'v')
    if kind == 'inlineStr':
        return _text(cell.find(_NS + 'is'))
    if raw is None or (raw == '' and kind != 'str'):
        if cell.find(_NS + 'f') is not None:
            return _CellError('Workbook formula has no cached value.')
        return None
    if kind == 's':
        index = int(raw)
        if not 0 <= index < len(strings):
            raise ValueError('Invalid shared string index')
        return strings[index]
    if kind == 'n':
        number = float(raw)
        return number if math.isfinite(number) else _CellError('Non-finite workbook number.')
    if kind == 'b' and raw in ('0', '1'):
        return raw == '1'
    if kind in ('str', 'd'):
        return raw
    if kind == 'e':
        return _CellError(f'Workbook cell contains {raw[:64]}.')
    return _CellError('Unsupported workbook cell type.')


@lru_cache(maxsize=1)
def _sheet_catalog(path):
    with ZipFile(path) as archive:
        with _XmlInput(archive, 'xl/workbook.xml', 1024 * 1024) as source:
            workbook = ET.parse(source).getroot()
        with _XmlInput(archive, 'xl/_rels/workbook.xml.rels', 1024 * 1024) as source:
            relations = {rel.attrib['Id']: rel for rel in ET.parse(source).getroot()}
        sheets = {}
        for sheet in workbook.findall(f'{_NS}sheets/{_NS}sheet'):
            relation = relations[sheet.attrib[f'{{{_REL}}}id']]
            if relation.get('Type') == _REL + '/worksheet':
                sheets[sheet.attrib['name'].casefold()] = _target(relation)
        if not sheets:
            raise _FormulaError('Workbook has no worksheets.')
        shared = next((_target(rel) for rel in relations.values()
                       if rel.get('Type') == _REL + '/sharedStrings'), None)
        return sheets, shared


@lru_cache(maxsize=1)
def _load_sheet(path, part, shared):
    with ZipFile(path) as archive:
        strings = []
        if shared:
            with _XmlInput(archive, shared, 16 * 1024 * 1024) as source:
                strings = [_text(node) for node in ET.parse(source).getroot() if node.tag == _NS + 'si']
        cells = {}
        sheet_data = None
        with _XmlInput(archive, part, 32 * 1024 * 1024) as source:
            for event, node in ET.iterparse(source, events=('start', 'end')):
                if event == 'start' and node.tag == _NS + 'sheetData':
                    sheet_data = node
                elif event == 'end' and node.tag == _NS + 'row' and sheet_data is not None:
                    for cell in node.findall(_NS + 'c'):
                        value = _cell_value(cell, strings)
                        if value is not None:
                            row, col = _address(cell.attrib['r'])
                            cells[(row << 15) | col] = value
                    if len(cells) > 750_000:
                        raise _FormulaError('Worksheet exceeds the cell limit.')
                    sheet_data.remove(node)
                elif event == 'end' and node is sheet_data:
                    sheet_data = None
        return cells


@dataclass(frozen=True)
class _Reference:
    sheet: dict
    rows: range
    cols: range
    is_range: bool

    def values(self):
        for row in self.rows:
            for col in self.cols:
                value = self.sheet.get((row << 15) | col)
                if isinstance(value, _CellError):
                    raise _FormulaError(value.message)
                yield value


_TOKEN = re.compile(
    r'(?P<number>(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[Ee][+-]?[0-9]+)?)'
    r'|(?P<string>"(?:[^"\r\n]|"")*")'
    r'|(?P<sheet>\'(?:[^\'\r\n]|\'\')*\')'
    r'|(?P<name>[A-Za-z_$][A-Za-z0-9_.$]*)'
    r'|(?P<symbol>[+*/(),!:\-])'
)


def _tokens(expression):
    pos = 0
    while pos < len(expression):
        if expression[pos].isspace():
            pos += 1
            continue
        match = _TOKEN.match(expression, pos)
        if not match:
            raise _FormulaError(f'Unsupported character at position {pos + 1}.')
        kind, text = match.lastgroup, match.group()
        yield (text if kind == 'symbol' else kind, text)
        pos = match.end()
    yield ('end', '')


def _number(value):
    if type(value) not in (int, float):
        raise _FormulaError('Expected a number.')
    if not math.isfinite(value):
        raise _FormulaError('Number is outside the supported range.')
    return value


_OPERATORS = {'+': (1, lambda a, b: a + b), '-': (1, lambda a, b: a - b),
              '*': (2, lambda a, b: a * b), '/': (2, lambda a, b: a / b)}


class _Parser:
    def __init__(self, expression):
        self.tokens = iter(_tokens(expression))
        self.token = next(self.tokens)
        self.cell_budget = 250_000

    def take(self, kind):
        if self.token[0] != kind:
            raise _FormulaError(f'Expected {kind}.')
        text = self.token[1]
        if kind != 'end':
            self.token = next(self.tokens)
        return text

    def expression(self, depth=0, minimum=1):
        if depth >= 32:
            raise _FormulaError('Formula is nested too deeply.')
        kind = self.token[0]
        if kind in ('+', '-'):
            value = _number(self._scalar_after_sign(kind, depth))
        elif kind == '(':
            self.take('(')
            value = self.expression(depth + 1)
            self.take(')')
        elif kind == 'number':
            value = _number(float(self.take('number')))
        elif kind == 'string':
            value = self.take('string')[1:-1].replace('""', '"')
        elif kind in ('name', 'sheet'):
            value = self.named(kind, depth)
        else:
            raise _FormulaError('Expected a value, cell reference, or function.')
        while self.token[0] in _OPERATORS:
            op = self.token[0]
            precedence, apply = _OPERATORS[op]
            if precedence < minimum:
                break
            self.take(op)
            right = self.expression(depth + 1, precedence + 1)
            value = _number(apply(_arithmetic_value(value), _arithmetic_value(right)))
        return value

    def _scalar_after_sign(self, kind, depth):
        self.take(kind)
        value = _arithmetic_value(self.expression(depth + 1, 3))
        return value if kind == '+' else -value

    def named(self, kind, depth):
        name = self.take(kind)
        if kind != 'name' or self.token[0] != '(':
            return self.reference(kind, name)
        function = name.upper()
        if function not in {'SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'COUNTBLANK',
                            'COUNTIF', 'COUNTIFS'}:
            raise _FormulaError(f'Unsupported function: {name}.')
        self.take('(')
        args = [self.expression(depth + 1)]
        while self.token[0] == ',':
            self.take(',')
            args.append(self.expression(depth + 1))
        self.take(')')
        return _aggregate(function, args)

    def reference(self, kind, name):
        sheet = None
        if self.token[0] == '!':
            self.take('!')
            sheet = name if kind == 'name' else name[1:-1].replace("''", "'")
            name = self.take('name')
        elif kind == 'sheet':
            raise _FormulaError('Expected ! after the worksheet name.')
        start_row, start_col = _address(name)
        is_range = self.token[0] == ':'
        if is_range:
            self.take(':')
            end_row, end_col = _address(self.take('name'))
        else:
            end_row, end_col = start_row, start_col
        low_row, high_row = sorted((start_row, end_row))
        low_col, high_col = sorted((start_col, end_col))
        rows, cols = range(low_row, high_row + 1), range(low_col, high_col + 1)
        self.cell_budget -= len(rows) * len(cols)
        if self.cell_budget < 0:
            raise _FormulaError('Formula references more than 250,000 cells.')
        try:
            sheets, shared = _sheet_catalog(_WORKBOOK)
            part = next(iter(sheets.values())) if sheet is None else sheets.get(sheet.casefold())
            if part is None:
                raise _FormulaError('Unknown worksheet.')
            cells = _load_sheet(_WORKBOOK, part, shared)
        except _FormulaError:
            raise
        except (OSError, BadZipFile, ET.ParseError, KeyError, ValueError, RuntimeError,
                NotImplementedError, zlib.error):
            raise _FormulaError('Could not read the local workbook.') from None
        return _Reference(cells, rows, cols, is_range)


def _scalar(value):
    if not isinstance(value, _Reference):
        return value
    if value.is_range:
        raise _FormulaError('Use a range inside an aggregate function.')
    cell = next(value.values())
    return 0 if cell is None else cell


def _arithmetic_value(value):
    return _number(_scalar(value))


_COMPARISONS = {'=': operator.eq, '<>': operator.ne, '<': operator.lt,
                '>': operator.gt, '<=': operator.le, '>=': operator.ge}


def _criterion(value):
    value = _scalar(value)
    symbol = '='
    if isinstance(value, str):
        match = re.match(r'<=|>=|<>|[=<>]', value)
        if match:
            symbol, value = match.group(), value[match.end():]
        if any(char in value for char in '*?~'):
            raise _FormulaError('Wildcard criteria are not supported.')
        if re.fullmatch(r'[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[Ee][+-]?[0-9]+)?', value):
            value = _number(float(value))
    compare = _COMPARISONS[symbol]
    if isinstance(value, str):
        if symbol not in ('=', '<>'):
            raise _FormulaError('Ordering criteria must be numeric.')
        expected = value.casefold()
        if not expected:
            return lambda cell: compare(cell is None or cell == '', True)
        return lambda cell: compare(cell.casefold() if isinstance(cell, str) else None, expected)
    if isinstance(value, bool):
        return lambda cell: isinstance(cell, bool) and compare(cell, value)
    return lambda cell: type(cell) in (int, float) and compare(cell, value)


def _conditional_count(function, args):
    if len(args) % 2 or (function == 'COUNTIF' and len(args) != 2):
        raise _FormulaError(f'{function} expects cell/range and criterion pairs.')
    references = args[::2]
    if not all(isinstance(ref, _Reference) for ref in references):
        raise _FormulaError(f'{function} criteria must apply to cells or ranges.')
    shape = (len(references[0].rows), len(references[0].cols))
    if any((len(ref.rows), len(ref.cols)) != shape for ref in references):
        raise _FormulaError('COUNTIFS ranges must have identical dimensions.')
    tests = [_criterion(criterion) for criterion in args[1::2]]
    return sum(all(test(cell) for test, cell in zip(tests, row))
               for row in zip(*(ref.values() for ref in references)))


def _aggregate(function, args):
    if function in ('COUNTIF', 'COUNTIFS'):
        return _conditional_count(function, args)
    if function == 'COUNTBLANK':
        if len(args) != 1 or not isinstance(args[0], _Reference):
            raise _FormulaError('COUNTBLANK expects one cell or range.')
        return sum(value is None or value == '' for value in args[0].values())
    values = (value for arg in args
              for value in (arg.values() if isinstance(arg, _Reference) else (arg,)))
    if function == 'COUNTA':
        return sum(value is not None for value in values)
    numbers = [value for value in values if type(value) in (int, float)]
    if function == 'COUNT':
        return len(numbers)
    if function == 'SUM':
        return _number(math.fsum(numbers))
    if function == 'AVERAGE':
        if not numbers:
            raise _FormulaError('AVERAGE has no numeric values.')
        return _number(math.fsum(numbers) / len(numbers))
    return (min if function == 'MIN' else max)(numbers, default=0)


def evaluate(expression):
    """Return {'ok': True, 'value': scalar} or {'ok': False, 'error': str}.

    Example: evaluate('=COUNTA($A$2:$A$33503)') -> {'ok': True, 'value': 33502}.
    An initial '=' is optional. A1 references default to the first worksheet
    in data/nyc-film-permits.xlsx; qualify with Sheet!A1 or 'Sheet Name'!A1.
    Supports +, -, *, /, parentheses, and SUM, AVERAGE, MIN, MAX, COUNT,
    COUNTA, COUNTBLANK, COUNTIF, COUNTIFS over bounded rectangular ranges.
    Numeric aggregates ignore text and booleans; no Excel implicit coercion.
    Conditional counts support case-insensitive exact text and numeric
    comparisons, not wildcard patterns or full Excel criteria coercion.
    Dates stored as serial numbers remain numeric. Stored formulas are never
    executed; references read only their cached values. The first worksheet
    used is loaded on demand; the most recently read sheet is cached.
    """
    try:
        if not isinstance(expression, str) or len(expression) > 8192:
            raise _FormulaError('Enter a formula of at most 8192 characters.')
        text = expression.strip()
        parser = _Parser(text.removeprefix('='))
        value = parser.expression()
        parser.take('end')
        return {'ok': True, 'value': _scalar(value)}
    except _FormulaError as exc:
        return {'ok': False, 'error': str(exc)}
    except ZeroDivisionError:
        return {'ok': False, 'error': 'Division by zero.'}
    except OverflowError:
        return {'ok': False, 'error': 'Number is outside the supported range.'}
