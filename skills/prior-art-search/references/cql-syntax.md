# CQL Query Syntax Reference

EPO CQL (Common Query Language) is the query language used by `search_patents`. This reference covers all field codes, operators, and patterns.

## Field Codes

| Code | Searches | Example |
|------|----------|---------|
| `ti` | Title only | `ti="gene therapy"` |
| `ab` | Abstract only | `ab="CRISPR"` |
| `ta` | Title + Abstract (recommended for concept search) | `ta="checkpoint inhibitor"` |
| `txt` | All text: title, abstract, applicant and inventor names, plus claims and description where OPS holds full text | `txt="SEQ ID NO"` |
| `cl` | IPC + CPC classification combined | `cl="C07K16"` |
| `in` | Inventor name | `in="Doudna"` |
| `pa` | Applicant / assignee | `pa="ROCHE*"` |
| `pn` | Publication number | `pn="EP1000000"` |
| `pd` | Publication date (YYYYMMDD or YYYY) | `pd>=20230101` |
| `ap` | Application number | `ap="EP20200001"` |
| `pr` | Priority number | `pr="US20190001"` |
| `ic` / `ipc` | IPC classification | `ic="C07K16/28"` |
| `cpc` | CPC classification | `cpc="A61K39/3955"` |
| `ct` | Cited by (forward citations) | `ct="EP1000000"` |

## Operators

| Operator | Usage | Notes |
|----------|-------|-------|
| `AND` | Both terms required | Must be uppercase |
| `OR` | Either term matches | Must be uppercase |
| `NOT` | Exclude term | Must be uppercase |
| `=` | Equals / contains | Standard comparison |
| `>=` / `<=` | Date comparisons | For `pd` field |
| `within` | Date range | `pd within "20200101,20231231"` |
| `prox/distance<=n` | Two terms within n words | `txt=kinase prox/distance<=10 txt=inhibitor` |

## Wildcards and Phrases

- **Right truncation**: `antibod*` matches antibody, antibodies, antibodies
- **Phrase search**: `ti="gene therapy"` (double quotes)
- **No left truncation**: `*kinase` is NOT supported
- **No single-character wildcard**: `?` is NOT supported

## Proximity

`prox/distance<=n` needs one term or phrase on each side. With an OR group on either side, OPS returns too few results without an error, so expand the groups into pairs:

```
(txt=kinase prox/distance<=10 txt=inhibitor) OR (txt=kinase prox/distance<=10 txt=antagonist)
```

## Parentheses for Grouping

```
(ta="PD-1" OR ta="PD1" OR ta="PDCD1") AND ta="antibody"
```

Parentheses control operator precedence. Use them whenever mixing AND/OR.

## Common Search Patterns

### Topic Search (Most Common)
```
ta="checkpoint inhibitor" AND ta="cancer"
ta="bispecific antibody" AND (ta="PD-1" OR ta="PD1")
```

### Applicant + Topic
```
pa="MERCK*" AND ta="immunotherapy" AND pd>=2020
pa="NOVARTIS*" AND ic="A61K"
```

### Inventor Search
```
in="Doudna" AND ta="CRISPR"
in="Yamanaka" AND ic="C12N"
```

### Classification Search
```
ic="C07K16/28" AND ta="bispecific"
cpc="A61K39/3955" AND pd>=2022
```

### Forward Citations (Patents Citing a Document)
```
ct="EP3750919"
ct="US10000000" AND pa="PFIZER*"
```

### Combined Date Range
Use the `published_after` and `published_before` parameters instead of CQL date syntax — they handle the formatting automatically.

For CQL date ranges directly:
```
pd within "20200101,20231231"
pd>=2020 AND pd<=2023
```

## IPC/CPC Classification Quick Reference (Life Sciences)

| Class | Technology Area |
|-------|----------------|
| `A61K` | Medicinal preparations |
| `A61K39/` | Medicinal preparations containing antigens/antibodies |
| `A61K31/` | Small molecule drugs |
| `A61K47/` | Drug delivery / carriers |
| `A61P35/` | Antineoplastic agents |
| `C07K16/` | Immunoglobulins (antibodies) |
| `C07K14/` | Peptides / proteins |
| `C12N15/` | Genetic engineering (vectors, recombinant DNA) |
| `C12N5/` | Cell culture / tissue engineering |
| `C12N9/` | Enzymes |
| `C12Q1/` | Diagnostic methods (measuring/testing biological material) |
| `G01N33/` | Immunoassays / biospecific binding assays |
| `G16B` | Bioinformatics |

## Counts

OPS returns one publication per patent family (DOCDB simple family), so a result count is a family count. Each result carries its family id. Adding `pn=EP` (or `pn=US`, `pn=WO`) counts families with a matching publication from that office and shows that member.

## Tips

1. **Start with `ta=`** (title + abstract) for concept searches — it's the best balance of precision and recall
2. **Use `txt=`** when `ta=` misses relevant results. It also searches claims and description, so it finds documents that mention a concept only in passing; expect many more hits and more noise
3. **There is no claims-only index.** OPS rejects `claims=`, `desc=`, `ftxt=` and `extftxt=` as invalid index names. To check claimed scope, use `search_in_patent_text` with `section_filter` set to claims

## Full Text in CQL

- `txt=` supports phrases, `*` right truncation and `prox/distance<=n`
- Claims and description are matched only where OPS holds full text (EP, WO and US among others), so `txt=` recall varies by office

**Recommended approach:** Use `ta=` or `txt=` for CQL filtering, then use `search_in_patent_text` to read the matching passages in specific patents.
3. **Applicant names vary**: Use wildcards (`pa="ROCHE*"`) to catch variants (Roche, Roche Holding AG, F. Hoffmann-La Roche)
4. **Classification precision**: `ic="C07K16/"` catches all antibody subclasses; `ic="C07K16/28"` is specific to antibodies against receptors
5. **Date filtering**: Prefer `published_after`/`published_before` parameters over CQL `pd=` — they handle edge cases automatically
6. **Combine strategies**: Use broad classification + narrow keywords for best coverage: `ic="A61K39/" AND ta="bispecific"`
