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

---

# Quote Conditions Design QA — 2026-10-04

Scope: inquiry and quoting modules only. Prior holding-details QA above is preserved; its acceptance state is not changed by this release.

## Source and comparison

- Reference: C:/Users/MT/AppData/Local/Temp/codex-clipboard-0bb841ce-ff7e-4d43-ada7-d102057d7cc6.png
- Decision-icon reference: C:/Users/MT/AppData/Local/Temp/codex-clipboard-65fc535e-437c-452b-8dd5-ea42becc9273.png
- Desktop frame: 865 x 523; mobile frame: 390 x 844. Desktop reference and final implementation were inspected together.
- Actual production QuoteConditionRow and QuoteTradeInfo components are rendered in the local interactive fixture; its header/navigation/test state are fixtures, not connected wallet data.
- Evidence: F:/Unstandardized_Products/NST/.tmp-deploy/quote-design-20261004/desktop-results.png, desktop-pending.png, desktop-seller.png, mobile-pending.png, mobile-seller.png.

## Fidelity and iterations

- Border: common 1px row border and 7px radius for buyer/seller; selected quote uses green border and subtle green surface. Shared order frame and full-width bar replace disparate rounded/glowing controls.
- Layout: seller, quotation time, compact metrics, parameter/decision controls, right decision status; one selected-quote trade information panel below the records. Historical records remain expandable, preserving lifecycle/history requirements.
- Typography: existing Inter/Chinese system fallback retained; quote title 14px semibold, metadata/metric labels 11px, values 14px. Row height and dense dividers adjusted after screenshot comparison.
- Color: reference dark blue-green surfaces, muted labels, mint acceptance, red rejection; disabled controls subdued. Existing order progress and permissions are preserved rather than reconstructed from the screenshot.
- Icons: installed Phosphor fill check-circle/x-circle and caret-down, with real SVG rendered inside library shadow DOM. No custom SVG illustration or raster substitution.
- Iteration 1 fixed action buttons stacking vertically at desktop width; iteration 2 tightened row spacing and fixed the narrow fixture header button wrapping.
- Content: untouched quote decision slot is blank, not pending/temporarily locked. Only quote status 1/2 gets the requested decision badge. Expired/cancelled records keep real status inside parameter details/history and are not called rejected.
- Mobile: metric blocks wrap, actions stay usable, actual button heights 40px; no horizontal overflow (scrollWidth 375 <= viewport 390). Desktop scrollWidth 850 <= viewport 865.

## Interactions and evidence

- Pending fixture: decision text ["", ""], no trade information panel.
- Mock rejection followed by mock acceptance: ["已拒绝 · 已失效", "已接受 · 已锁定"], processed controls disabled, one trade panel.
- Parameter details and quote-list expand/collapse tested through browser controls.
- Seller view uses the same row frame/metrics/trade panel, omitting buyer-only acceptance/rejection buttons.
- Desktop DOM: both row borders 1px/radius 7px; three library icons svgReady=true; no captured error/warning logs.
- Component tests and page integration tests cover unacted, accepted, rejected, expired, cancelled, unknown states and confirm actual handler gating is retained.
- No real wallet signature/USDT transfer was submitted. Browser acceptance covers real rendered shared components with explicit mocked state, not a completed connected-wallet transaction.

Scoped quote-module final result: passed
