# My Orders Holding UI Design QA

## Sources

- Desktop exercise reference: `C:/Users/MT/AppData/Local/Temp/codex-clipboard-a82b45e2-4022-48e3-b250-4444eede27b5.png`
- Mobile holding reference: `C:/Users/MT/AppData/Local/Temp/codex-clipboard-99a5b03a-154e-420e-8d61-b99b23921b4d.png`
- Mobile margin reference: `C:/Users/MT/AppData/Local/Temp/codex-clipboard-8fd8bf1f-f56a-4fa3-acef-2129b5ad0a72.png`
- Previous implementation evidence: `C:/Users/MT/AppData/Local/Temp/codex-clipboard-fe7ce79d-6a9d-468c-babe-ed5627a0f518.png`

## Target States

- Desktop: matched holding with buyer-initiated and seller-initiated exercise perspectives.
- Mobile/tablet: holding list, expanded order summary, active exercise perspective, margin overview, margin-call progress, fee and feed records.
- Mobile/tablet margin detail: buyer and seller margin cards with risk scales and margin-call timeline.

## Comparison And Fixes

1. Bound request, seller feed, and timeout feed actions to the visible buyer/seller perspective so the opposite card cannot submit.
2. Applied buyer blue and seller orange treatment by perspective, including the seller feed action and exact status copy.
3. Moved exercise status above margin overview to match the reference flow.
4. Added selectable holdings, state filtering, and compact/detail list switching; only the selected holding renders its full detail.
5. Replaced the full risk bar with a value-proportional progress bar and state-colored threshold markers.
6. Added side-specific margin-call copy with the current shortfall and required top-up amount.
7. Reordered records to show full-width fee details first, followed by latest valuation and margin records; valuation history supports expand/collapse.
8. Kept the two-column buyer/seller margin layout and the current-viewer-only mobile exercise layout.

## Verification History

- `npm run build`: passed on 2026-07-20 after the final UI changes.
- `git diff --check -- frontend/src/pages/MyOrders.tsx design-qa.md`: passed.
- Responsive shell check: passed at 430 x 932 in the Codex in-app browser with no horizontal overflow.
- Connected holding-state capture remains dependent on the user's wallet session; behavior was verified from the role/state branches and production TypeScript build.
- Seller-initiated exercise uses the deployed UUPS V2 exercise interface completed in the preceding contract upgrade work.

## Final Result

Passed for implementation, responsive shell, interaction branches, and production build. Connected-wallet pixel comparison should be repeated on the deployed page with the user's test account after upload.

final result: passed
