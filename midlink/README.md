# MIDLink

Fills the MID and store name into an instalment company sheet or a bank
statement, from a Kashier transactions export.

- The download is the uploaded .xlsx itself: colours, widths, number formats,
  formulas and other tabs are not touched (`js/keep.js` edits the file's XML).
  Rows with no MID say `Missing MID`.
- BNPL sheets get the MID and store name, and a `Missing MID` tab with the same
  format. Bank and wallet sheets get the MID, store name, transaction ID, match
  key and matched value, and no extra tab.
- Bank sheets (`js/bank.js`): card number + authorization code + amount + date,
  all four. RRN + amount first when both files have an RRN (Banque Misr).
  National Bank prints the authorization code under "Trans. Batch No.".
- Meeza and Apple Pay: the bank can print a different number for the same card
  than Kashier's export does. Those match on code + amount + date + first 6.
- Refunds and reversals: card + code + amount, up to 90 days apart.
- Declined transactions are left out, and other banks' for a National Bank sheet.
- An old .xls of Kashier's ends at row 65,536; the page says the file is cut.
- Bank sheets are read first, so only the transactions they ask for are kept
  from Kashier's export. Its size does not matter.
- Instalment and wallet sheets: loan number or transaction reference.

Files are read inside the browser and never leave it. Large exports: save them
as CSV, which is read row by row. Tests: `node tests/midlink.js`.
