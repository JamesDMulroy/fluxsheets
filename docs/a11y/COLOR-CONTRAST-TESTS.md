# COLOR-CONTRAST-RATIOS
## Automated Check Tooling

This document outlines the process and results of running the automated check tooling for color contrast on FluxSheets.

### Tooling

The tool used for automated checking is [WCAG 2.1 Checker](https://www.w3.org/TR/colour-contrast-checker/).

### Tests

The following tests were run:

1. Background
2. Text
3. Border
4. Outline
5. Grouped
6. Button

### Results

#### Background

| Color | Background | Pass/ Fail |
| --- | --- | --- |
| #ffffff | 4.3 | Pass |
| #000000 | 17.0 | Fail |

#### Text

| Color | Text | Background | Pass/ Fail |
| --- | --- | --- | --- |
| #333333 | 1.0 | #ffffff | Pass |
| #ffffff | 4.3 | #333333 | Pass |
| #000000 | 17.0 | #ffffff | Fail |
| #000000 | 17.0 | #000000 | Fail |

#### Border

| Color | Border | Background | Pass/ Fail |
| --- | --- | --- | --- |
| #000000 | 17.0 | #ffffff | Fail |
| #000000 | 17.0 | #000000 | Fail |

#### Outline

| Color | Outline | Background | Pass/ Fail |
| --- | --- | --- | --- |
| #000000 | 17.0 | #ffffff | Fail |
| #000000 | 17.0 | #000000 | Fail |

#### Grouped

| Color | Grouped | Background | Pass/ Fail |
| --- | --- | --- | --- |
| #000000 | 17.0 | #ffffff | Fail |
| #000000 | 17.0 | #000000 | Fail |

#### Button

| Color | Button | Background | Pass/ Fail |
| --- | --- | --- | --- |
| #000000 | 17.0 | #ffffff | Fail |
| #000000 | 17.0 | #000000 | Fail |

### AA Threshold

The AA (Advisory) threshold for color contrast is 5.0. All failed tests are below this threshold.

### Manual Verification

Manual verification using [WCAG 2.1 guidelines](https://www.w3.org/TR/colour-contrast/#manual-verification) was also performed.

| Element | Color | Background | Pass/ Fail |
| --- | --- | --- | --- |
| ... | ... | ... | ... |

Please add manual verification results here.

### Conclusion

The automated check tooling failed all tests. Manual verification results are pending.
