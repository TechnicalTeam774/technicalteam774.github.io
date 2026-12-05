# IDH Settlement

Checks that the Banque Misr (BM) upload sheet and the Finance breakdown for IDH — Almokhtabar (MID-22603-278)
and Alborg (MID-22602-427) — are equal, per lab and in total, to the last decimal. Every equal day is saved to a
team record.

- **Inputs:** the BM sheet (yellow) and the breakdown you prepared, or the `elmokhtabr` / `elborg` settlement files
  to build both from their IDH tab (2nd tab). Excel or CSV, any order.
- **Builds:** the BM sheet (Almokhtabar block first, Alborg below it, yellow cells) and the breakdown (one row per lab),
  in the same format as the sheets already sent to the bank.
- **Rule:** while the BM sheet and the breakdown differ, nothing is saved and nothing can be downloaded. No rounding anywhere.
- **Team records:** a Google Sheet with tabs `Records` and `Lines`, read and written with each person's own Google
  account (the same Google client as Event Settlement). Access is controlled by Google Sheets sharing.
  No data, keys or sheet IDs are stored in this repository.

## Team link

`https://technicalteam774.github.io/idh-settlement/#c=<OAuth client ID>&s=<records sheet ID>`

The values are kept in the browser (localStorage) and removed from the address bar.

## Third-party files

- `vendor/xlsx.full.min.js`: SheetJS Community Edition, Apache License 2.0 (`vendor/xlsx.LICENSE`).
- `fonts/`: IBM Plex Sans, IBM Plex Sans Arabic and IBM Plex Mono, SIL Open Font License 1.1 (`fonts/OFL-LICENSE.txt`).
