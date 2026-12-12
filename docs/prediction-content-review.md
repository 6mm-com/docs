# Prediction documentation review

The 17 Prediction pages are in the standard Fern navigation in 20 languages.
This checklist stays outside the public navigation. The content review on
2026-12-13 covered the documentation and the 6MM admin prototype. Production
settlement behavior and release approval remain unverified.

## Evidence and remaining decisions

The admin project's README identifies it as a static prototype with simulated
data. Its `docs/PREDICTION-LIST-SCHEMA.md` limits the shared schema to seven
query views. The views describe what an operator sees. They cannot establish
how the settlement service resolves an order.

| Topic | Evidence checked | What still needs confirmation |
| --- | --- | --- |
| Equal opening and settlement prices | `prediction-list-schema.js` lists directions and outcomes. [Up/Down](../fern/docs/pages/prediction/up-down.mdx) and [Custom](../fern/docs/pages/prediction/custom.mdx) defer ties to product rules. | Product and settlement teams should confirm the outcome, stake and fee treatment for both games. |
| Pool odds | The pricing controls in `app.js` describe the formula used in the [odds guide](../fern/docs/pages/prediction/odds.mdx). | Confirm the production formula, when pool balances are sampled and when the order locks the odds. |
| Grid boundaries | The prototype grid guide describes entering or crossing an interval within a time window. | Confirm inclusive edges, timestamps, sampling, gaps, interpolation and finality after a hit. |
| Grid settings | The [grid guide](../fern/docs/pages/prediction/grid.mdx) uses sample dimensions, timing and return factors. | Confirm enabled dimensions, intervals and odds bounds per deployment before publishing any defaults. |
| Precision | At a recorded multiplier of 4.85, a stake of 100 gives a gross payout of 485 and a gain of 385 before separate fees. The prototype also shows a rounded 4.9 label. | Confirm stored precision, rounding order and currency precision. Keep the displayed label separate from the accepted multiplier. |
| Refunds and voids | `BACKEND-INTEGRATION.md` excludes both from valid stake. The [exceptions guide](../fern/docs/pages/prediction/refunds-exceptions.mdx) directs readers to the actual transactions. | Confirm amendment and cancellation eligibility, refund amounts, fee reversals and time limits. |
| Fees | `BACKEND-INTEGRATION.md` names a platform service fee category. The [fees guide](../fern/docs/pages/prediction/fees.mdx) leaves rates open. | Finance should identify the applicable fee schedule, charging basis and whether displayed amounts include fees. |
| Partner access | The [Java integration guide](../fern/docs/pages/sdk/agent-sdk/java/seconds-trading.mdx) separates frontend mode, authentication and funding. | Verify enabled funding routes, API access and Widget capabilities for each partner. |
| Grid history | `prediction-list-schema.js` includes settlement price and result cell. The gameplay guide describes a time-window touch. | Confirm which event and price history establish a hit when the final price lies outside the cell. |
| Pricing inputs | The prototype describes the mark price and volatility as model inputs. | Confirm the price source, retained evidence and probability estimator with the backend team. |

Record the decision, reviewer, date and versioned evidence for each item when
available. Keep changes local pending user testing and business review.

## Translation and release checks

- The [overview](../fern/docs/pages/prediction/overview.mdx) directs readers to
  the applicable platform terms and the accepted order and settlement record.
  Keep this qualification in every locale.
- Run `npm run check` for translated USDT examples, shared anchors, code,
  internal links and the source manifest. Use `npm run preview:prediction`
  to inspect the rendered examples and language switches.
- Review translations of odds, stake, payout and result with native speakers.
  The English and Simplified Chinese originals were authored together. The
  initial Traditional Chinese edition used OpenCC and 17 other editions used
  machine-assisted translation. Automated checks cannot establish editorial
  or business approval.
