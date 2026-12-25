# FluxSheets — Product Description

> Version: 0.3.4 | Port: 1427 (dev) / 18428 (local REST API, opt-in, token-gated)
> Stack: Tauri 2 + React 19 + TypeScript 5.8 + Zustand 5 + Vite 7
> Identifier: com.summitflux.fluxsheets

## What It Is

FluxSheets is a professional spreadsheet application with a custom-built formula engine supporting ~174 functions including modern dynamic array formulas (LAMBDA, LET, MAP, REDUCE, XLOOKUP). It uses a custom engine (not HyperFormula, avoiding GPLv3) and saves in the .fxs format. Designed as a capable alternative to Excel and Google Sheets for users who want desktop-native performance without subscription lock-in.

**Think of it as:** "A real spreadsheet app that respects your data" — a capable Excel alternative with dynamic arrays, charts, and pivots, running locally with no cloud dependency.

## Key Statistics

- **47,919 lines** of TypeScript/TSX code
- **149 TypeScript/TSX files** across 86 components and 53 library files
- **~174 formula functions** including dynamic arrays (LAMBDA, LET, MAP, REDUCE)
- **10 chart types** (bar, line, area, scatter, pie, combo, treemap, waterfall, radar, heatmap, Gantt)
- **Custom formula engine** — Tokenizer → Parser → AST → Evaluator pipeline
- **.fxs format** — JSON-based spreadsheet format (v1)

## Formula Engine

### Architecture
```
User Input: "=SUM(A1:A10)+IF(B1>0,B1*2,0)"
    ↓
Tokenizer → Tokens: [SUM, (, A1:A10, ), +, IF, (, B1, >, 0, ...)]
    ↓
Parser → AST: BinaryOp(Call(SUM, Range(A1:A10)), +, Call(IF, ...))
    ↓
Evaluator → Result: 42
    ↓
Dependency Graph → Topological Sort → Recalculation Order
```

### Function Categories (~174 Functions)

| Category | Count | Examples |
|----------|-------|---------|
| **Math** | 30+ | SUM, AVERAGE, ROUND, ABS, SQRT, LOG, MOD, POWER, RAND, PI |
| **Text** | 25+ | CONCAT, LEFT, RIGHT, MID, TRIM, UPPER, LOWER, SUBSTITUTE, TEXTJOIN |
| **Logical** | 10+ | IF, AND, OR, NOT, IFS, SWITCH, IFERROR, IFNA, XOR |
| **Lookup** | 15+ | VLOOKUP, HLOOKUP, INDEX, MATCH, XLOOKUP, XMATCH, OFFSET, INDIRECT |
| **Date/Time** | 20+ | TODAY, NOW, DATE, YEAR, MONTH, DAY, HOUR, MINUTE, DATEDIF, WORKDAY |
| **Statistical** | 25+ | STDEV, VAR, CORREL, LINEST, FORECAST, PERCENTILE, QUARTILE, MEDIAN |
| **Financial** | 30+ | NPV, IRR, MIRR, PMT, FV, PV, RATE, NPER, SLN, DDB, XNPV, XIRR |
| **Database** | 12 | DSUM, DCOUNT, DAVERAGE, DMIN, DMAX, DGET, DPRODUCT, DSTDEV, DVAR |
| **Engineering** | 15+ | CONVERT, DEC2BIN, DEC2HEX, BIN2DEC, HEX2DEC, COMPLEX, IMSUM |
| **Dynamic Array** | 10+ | UNIQUE, SORT, FILTER, XLOOKUP, LAMBDA, LET, MAP, REDUCE, SEQUENCE, RANDARRAY |
| **Information** | 10+ | ISBLANK, ISERROR, ISNUMBER, ISTEXT, TYPE, CELL, NA, ISNA |
| **Base Conversion** | 5+ | DEC2BIN, DEC2OCT, DEC2HEX, BIN2DEC, OCT2DEC, HEX2DEC |

### Dynamic Array Formulas
FluxSheets supports modern Excel-equivalent dynamic arrays:
- **LAMBDA** — Create custom functions with named parameters
- **LET** — Assign names to intermediate calculations
- **MAP** — Apply a function to each element of an array
- **REDUCE** — Reduce an array to a single value
- **FILTER** — Filter rows based on criteria
- **SORT** — Sort arrays by column
- **SORTBY** — Sort by another array
- **UNIQUE** — Remove duplicate values
- **SEQUENCE** — Generate a sequence of numbers
- **RANDARRAY** — Generate random number arrays
- **XLOOKUP** — Modern lookup function replacing VLOOKUP

## Major Features

### Charts (10 Types)
Bar (vertical/horizontal/stacked), Line (with/without markers), Area (stacked/100%), Scatter (with trend lines), Pie (with labels/explode), Combo (mixed types), Treemap, Waterfall, Radar/Spider, Heatmap, Gantt.

### Conditional Formatting
- **Color scales** — 2-color and 3-color gradients based on cell values
- **Data bars** — In-cell bar visualization
- **Icon sets** — Arrows, traffic lights, flags, stars based on thresholds
- **Custom rules** — Formula-based conditional formatting
- **Multiple rules** — Stack and prioritize rules per range

### Pivot Tables
- **Drag-and-drop** field arrangement (rows, columns, values, filters)
- **Aggregation functions** — Sum, count, average, min, max, product, stdev
- **Value formatting** — Number, percentage, difference from
- **Expandable/collapsible** groups
- **Slicers** — Visual filtering controls connected to pivot tables

### Data Management
- **Named ranges** — Define and manage named cell references for cleaner formulas
- **Data validation** — Cell-level input constraints (list, number range, date range, text length, custom formula)
- **Dropdown lists** — In-cell selection from validation lists
- **Goal seek** — Find input values that produce desired output
- **Scenario manager** — Save and compare what-if scenarios with named parameter sets
- **Auto-fill** — Smart pattern detection for series, dates, formulas

### Grid Features
- **Virtualized rendering** — Handles large datasets (10K+ rows) with smooth scrolling
- **Sparse cell storage** — Only stores non-empty cells (memory efficient)
- **Shared styles array** — Deduplicates formatting data
- **Freeze panes** — Lock rows/columns while scrolling
- **Column/row resize** — Drag to resize, auto-fit to content
- **Merge cells** — Merge and center across ranges
- **Cell formatting** — Number formats, alignment, borders, fill colors, fonts

### Print Engine
- **Page setup** — Orientation, paper size, scaling
- **Margins** — Top, bottom, left, right, header, footer
- **Headers/footers** — Page numbers, date, file name, custom text
- **Print area** — Define specific ranges to print
- **Print preview** — WYSIWYG preview before printing
- **Page breaks** — Manual and automatic page break management

### Additional Features
- **Sparklines** — Inline mini-charts within cells (line, bar, win/loss)
- **Command-pattern undo** — Full undo/redo with operation history
- **Dependency graph** — Topological sort for correct formula evaluation order
- **Cell comments** — Add notes to cells with threaded discussions
- **Find & replace** — Search across sheets with regex support
- **Multiple sheets** — Tabbed worksheet management with cross-sheet references

## .fxs File Format

JSON-based format (v1) storing:
```json
{
  "version": 1,
  "sheets": [{
    "name": "Sheet1",
    "cells": { "A1": { "value": 42, "formula": "=SUM(B1:B10)", "style": 0 } },
    "styles": [{ "bold": true, "color": "#000000" }],
    "columns": { "A": { "width": 120 } },
    "rows": { "1": { "height": 25 } },
    "merges": ["A1:B2"],
    "conditionalFormats": [...],
    "charts": [...],
    "pivotTables": [...]
  }],
  "namedRanges": { "Revenue": "Sheet1!A1:A100" },
  "metadata": { "author": "...", "created": "..." }
}
```

## Target Users

- Business analysts building financial models and reports
- Accountants managing budgets, invoices, and financial statements
- Data analysts doing ad-hoc analysis without Python/R
- Students learning spreadsheet skills
- Small business owners tracking inventory, sales, and expenses
- Anyone wanting a capable spreadsheet without Microsoft/Google subscriptions
