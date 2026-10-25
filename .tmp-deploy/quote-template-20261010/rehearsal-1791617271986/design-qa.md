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

---

# Seller quote collapse QA — 2026-10-04

Scope: add the requested master collapse and independent quote/trade folds; do not redesign unrelated order metadata, transaction progress, currencies or eligibility rules.

## Source and rendered evidence

- Expanded reference: C:/Users/MT/AppData/Local/Temp/codex-clipboard-2374337c-6a19-4fde-a097-62aded5d1858.png (864 x 518).
- Collapsed reference: C:/Users/MT/AppData/Local/Temp/codex-clipboard-0b17d243-154e-42ab-8f29-9fe93a3bf027.png (864 x 147, card-only crop).
- Actual shared production components in an interactive mock fixture: http://127.0.0.1:43405.
- Desktop viewport 864 x 518 CSS px; screenshot content 849 x 518 due to browser scrollbar. No bitmap resampling; comparison uses app/card regions at CSS density 1.
- Evidence under F:/Unstandardized_Products/NST/.tmp-deploy/quote-collapse-20261004/: expanded.png, collapsed.png, collapsed-card.png, independent-panels.png, mobile.png, browser.json.
- Expanded reference/render and collapsed reference/card crop inspected in the same comparison call. Actual root card headers/progress contain existing extra metadata; fixture uses a representative compact header. This is not claimed as full authenticated-page pixel equivalence.

## Required surfaces and interaction checks

- Fonts: retained existing Inter/Chinese fallbacks; summary labels 11px, values 14px semibold; readable at mobile width and no clipped controls.
- Spacing/layout: common thin borders and 7px radius; persistent four-column direction/notional/quote time/expiry summary, two columns on mobile. Master toggle stays in the header next to existing actions.
- Colors/tokens: retained last release's dark blue-green/mint palette; screenshot cyan tint is not used to recolor unrelated app controls. CNY stays CNY per the confirmed price-unit rule, not the screenshot's RMB label.
- Assets/icons: existing Phosphor caret icon, rotated according to open/closed state; no generated/custom illustration required.
- Copy: clear expanded/collapsed accessible button labels; no change to actual funds or quotation status records. Seller price-confirmation/rejection controls remain in the trade panel.
- Master collapsed: only header/actions and four summary fields visible; detail and trade bounding-box heights are zero and price-confirmation controls are absent from the accessibility tree.
- Inner quote/trade can fold independently. Closing trade hides its transaction buttons. Master close/reopen retains the trade panel's previously closed state because children stay mounted beneath a hidden wrapper.
- Keyboard semantics: button controls with aria-expanded and explicit labels; master stops click bubbling and only invokes its supplied UI callback once.
- Mobile 390 x 844: scrollWidth 375 <= viewport 390, no horizontal overflow.
- Console warnings/errors captured: none.

## Comparison history

- Initial fixture metadata wrapped into an extra desktop row, increasing header density; removed unnecessary whole-header width reservation while preserving title/action separation. Recaptured expanded.png and collapsed-card.png at the same desktop viewport.
- The requested fold boundary and retained summary match the two reference states. Existing lifecycle progress, parameter comparison, metadata, CNY unit and role permissions are intentionally preserved in production; no screenshot-driven chain-state modifications.
- P3: exact header metadata wrapping and mock-vs-real string lengths may differ. No actionable P0/P1/P2 collapse/interaction issue remains.

## Remaining test gap

- Browser interaction uses real production view components with explicit mock data. No connected-wallet signing, cancellation, archival or transfer was submitted; this QA does not constitute real-wallet business acceptance.

Scoped quote-collapse final result: passed
