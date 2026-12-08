# Government Reference Rates (A.P. Common SoR 2026-27)

Source: `SOR_2026-27.pdf` - "Common Schedule of Rates as per A.P. Revised Standard Data for the year 2026-27", effective 1 June 2026,
Board of Chief Engineers (cover letter dated 10.07.2026). Page numbers are **PDF pages** of that file.

## What is stored (table `gov_reference_rates`, bundled fallback `src/data/govReferenceRates.generated.ts`)
210 rows: 105 labour (PDF pp.14-17) and 105 material (PDF pp.19-24). Every row has source document, source file, section, PDF page, rate,
unit, rate year, effective date, price basis and notes. Regenerate with `scripts/sor/extract_sor_2026_27.py` then `generate_outputs.py`
(irregular rows are entered by hand in the script and every row is cross-checked against its page text).

## How they are shown
A separate "Government Reference Rates" section in Materials & Rates. Three kinds of rate are named and never mixed:
government reference rate (this section) / daily market benchmark (none connected) / supplier quotation (none recorded).
The "Current market rate" column says **unavailable** unless an administrator has recorded a real, sourced market rate
(`materials.is_market_verified = true`) for the matching item (Cement, Steel (TMT), Sand). Planning defaults are not treated as market rates.
Government rates are **not used by the cost estimator**.

## Special cases
* **Sand** (MAT-00027/28/29, PDF pp.20-21): the PDF says the fine-aggregate cum rate is Rs.0 under the free-sand policy and that the DLSC rate for the
  respective district is to be adopted. No district figure is given, so the rate is stored as NULL ("District rate"); nothing is invented for Guntur.
  The Rs.128 screening charge for screened sand is kept in the notes.
* **Steel** (TMT, structural flats/plates/sections): the PDF says "Monthly rate fixed by Sub-Committee, May 2025". Stored with
  `price_basis = dated_may_2025` and shown as "not current".
* **Labour unit**: the Part I labour table prints no unit. Part IV (PDF p.58) lists the same labour as "Per Day", so it is read as per day; the note on each row says so.
* **Area allowances** (20%-40% on the labour component of works) are in the notes, not added to the figures.

## Not extracted
Gates/hoists, machinery, aggregate-plant and hire tables (PDF pp.25-33); the roads "materials not covered" list (pp.34-45, mostly "as per ..." references);
conveyance/hire (pp.46-56); composite work-item rates of Parts II-IV (building, water supply and electrical items).
