# Etsy reviews (Asli's shop export)

Every review on the ButterLu Etsy shop, as Asli downloaded it from Etsy and Justin
uploaded it on 2026-12-10. The files are unchanged from the upload. Etsy splits the
download into files of 2,000, newest first.

| File | Reviews | Dates |
|---|---|---|
| `reviews-1.json` | 2,000 | 2023-02-19 to 2026-12-10 |
| `reviews-2.json` | 2,000 | 2021-10-26 to 2023-02-18 |
| `reviews-3.json` | 2,000 | 2020-12-03 to 2021-10-26 |
| `reviews-4.json` | 2,000 | 2019-12-29 to 2020-12-03 |
| `reviews-5.json` | 2,000 | 2018-09-06 to 2019-12-29 |
| `reviews-6.json` | 2,000 | 2017-04-12 to 2018-09-06 |
| `reviews-7.json` | 1,737 | 2014-01-08 to 2017-04-11 |
| **Total** | **13,737** | 2014-01-08 to 2026-12-10 |

Each row: `reviewer` (first name or username), `date_reviewed` (MM/DD/YYYY),
`star_rating` (1 to 5), `message` (empty on 6,629 rows), `order_id` (Etsy receipt id).

- Stars: 13,082 five, 422 four, 108 three, 55 two, 70 one. Average 4.92.
- 7,108 reviews have text.
- 12,331 distinct orders. 861 rows are exact copies of another row (same order,
  reviewer, date, stars and text). They are most likely one review per item on a
  multi-item order rather than export errors; drop exact copies before display.
- Completeness: the API reported 13,687 reviews on 2026-10-12, and 50 rows here are dated
  after that, which matches exactly.
- No listing id. Mapping a review to the frame it was about needs the receipt's
  transactions (Etsy OAuth, `transactions_r`), which the repo doesn't have.

## Use

This came from Asli's own download, not the Etsy API, so the API Terms caching and
freshness clauses in `docs/06` don't govern how it was obtained. The reviews are still
written by buyers, and `reviewer` and `order_id` are personal data: show at most the
first name, never the order id, keep the original date, and never present a review as a
purchase on butterlu.com (CLAUDE.md §3.5). Whether to republish on the site is still the
owner's call (G5).
