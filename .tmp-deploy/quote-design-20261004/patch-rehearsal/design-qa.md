# Holding Details Design QA

- Reference: `codex-clipboard-b2243c08-78c2-4e76-af66-804867cad563.png`
- Target: My Orders holding details, lower section.

## Implemented

- Replaced the vertically stacked fee detail records with a compact four-column fee table.
- Added a fee total row and kept long content inside a horizontal overflow boundary.
- Replaced the generic valuation record panel with a compact seven-column valuation table.
- Removed the separate margin record panel from the reference-aligned lower section.
- Preserved the existing margin-call progress and rules layout.

## Verification

- TypeScript and Vite production build passed.
- Responsive table widths and overflow constraints were checked in source.
- The authenticated holding state cannot be opened in the available in-app browser because no wallet session is available.

Final result: blocked
