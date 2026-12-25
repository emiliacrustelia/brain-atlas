# brain-atlas: build specification

Version 1.2, 25 December 2026. You need only this file and the repository, https://github.com/emiliacrustelia/brain-atlas, which holds the prototype (0.0.1): `README.md`, `ATTRIBUTION.md`, `index.html`, `css/`, `js/app.js`, `data/regions.json` and `models/`. Save this file there as `docs/SPEC.md`.

**How to read this**
- Requirements have ids (`IMP-04`). Cite them in tests, commits and pull requests. "Must" is binding.
- **[P]** is a proposal the owner has not agreed. Make it configurable. **[U]** is an unverified fact: check it before relying on it.
- Library versions are deliberately not stated. When adding one, check its current stable version, Rust or Node minimum and license, then pin it.
- Prices, limits and vendor rules were read on 24-25 December 2026. Recheck them before signing up.

## 1. Purpose, scope, non-goals

Published findings on a 3D brain: select a region to list its findings, or a paper to light its regions.

| Id | Requirement |
|---|---|
| SCP-01 | The site is public and never commercial. |
| SCP-02 | The unit of evidence is a **finding**: one result from one paper. Findings and atlas regions are many-to-many; each link keeps the paper's wording and any coordinate as written. |
| SCP-03 | First topic: human MRI studies of the hippocampus. First source: PubMed, behind a `Source` trait. |
| SCP-04 | Only abstracts are processed. Neither they nor sentences quoted from them appear on the public site. |
| SCP-05 | The public sees only findings the owner has checked. |

**Not in version 1:** automatic publication, coordinate-to-region matching, an outside batch API, full text, text search, effect sizes, public accounts, manually written findings, merge tooling, and a stable public data interface.

## 2. Architecture and repository

```
Cloud Scheduler -> import job -> PostgreSQL (Neon) <- review tool (owner's computer)
                       |                |
                       +-- starts --> publish-removals -> private R2 bucket -> Worker -> visitors
```

| Id | Requirement |
|---|---|
| ARC-01 | Backend: one Rust library with modules, plus two thin binaries: `atlas-job` (`import`, `publish-full`, `publish-removals`, `migrate`) and `atlas-review`, which runs only on the owner's computer. |
| ARC-02 | The `atlas-job` subcommands run from one container image as separate Cloud Run jobs, each with its own identity, secrets and database role. Another job makes the nightly dump (SEC-10). There is no public Cloud Run service. |
| ARC-03 | Only `import` holds the model key; only the publish jobs hold the Cloudflare data token. The two publish jobs have fixed arguments. `import` and the scheduler may run only `publish-removals`, without overrides. Only the owner's identity runs `publish-full` or rollback. |
| ARC-04 | The website is static files on Cloudflare. Published data sits in a non-public R2 bucket, served by a small Worker at `/data/*` on the same origin. Visitors never reach the database or a job. |
| ARC-05 | Work state lives in PostgreSQL, with leases; no queue service. Never hold a transaction open during a network call. |
| ARC-06 | Rust types are the source of truth for file formats. CI generates JSON Schema, then TypeScript types, and fails if the committed copies differ. |
| ARC-07 | The frontend is TypeScript and React, built with Vite. The public site and review screen are separate builds sharing components; no review code enters the public build. |

```
crates/atlas/    library: domain, sources, extract, ingest, store, publish; src/bin: atlas-job, atlas-review
migrations/      SQL, forward-only
schema/          generated JSON Schema
vocabulary/      region terms and the part-of table, versioned
web/src/         public, review, shared, scene, generated (replaces index.html, css/, js/)
edge/            Worker for /data/*
infra/, design/  cloud settings as code; tokens.json from Figma
eval/            PMID list and aggregate scores only
data/, models/   existing atlas files, with ATTRIBUTION.md
docs/decisions/  owner decisions, including the NLM record
```

**ARC-08** The repository is public. Tests use invented abstracts. Never commit real abstracts, labels quoting them, model responses or database dumps.

## 3. Data model

PostgreSQL. Ids are `bigint` identities, times are `timestamptz`, and enums are text with a CHECK. The schema `private` is unreadable to the `publish` role.

| Table | Main fields |
|---|---|
| `paper` | `paper_id`, `title`, `journal`, `pub_year`, `notice` (`none`, `corrected`, `concern`, `retracted`), `source_status` (`active`, `deleted`), `removed_at` (takedown), `merged_into`, `metadata_source`, `source_updated_at` |
| `paper_identifier` | `scheme` (`pmid`, `doi`, `pmcid`), `value`, `paper_id`, `is_primary`. Primary key `(scheme, value)` |
| `finding` | `finding_id`, `paper_id`, `statement` (1-500 characters), `method`, `null_result`, `state`, `content_hash`, `hash_version`, `proposal` (original, never edited), `sentence_hash`, `extractor_id`, `first_batch_id`, `superseded_by_batch`, `recheck_reason`, `skipped_at`, `reviewed_at`, `row_version` |
| `finding_region` | `finding_id`, `ordinal`, `region_id`, `match_type`, `side_basis`, `unmapped_reason`, `original_text`, `coordinate_text`, `x`, `y`, `z`, `coord_space` |
| `finding_field_status` | `finding_id`, `field`, `status` (`value`, `not_stated`), `extractor_id`, `batch_id`, `checked_at`. No row means "not looked for". Deferred with IMP-18 |
| `atlas`, `region`, `region_overlap` | Loaded from `data/regions.json` |
| `region_part_of` | `child_region_id`, `parent_region_id`, `checked_at` |
| `extractor` | `extractor_id`, code version, model id, prompt version, vocabulary version, `is_current` |
| `batch` | `batch_id`, `client_batch_id`, `source`, `kind` (`import`, `enrich`, `undo`), `status` (`planned`, `held`, `applied`, `discarded`, `undone`), `counts`, times |
| `batch_change` | `batch_id`, entity, entity id, action, `before`, `after`. Also stores held plans. Refers to `private` rows for evidence, never copying it |
| `source_checkpoint`, `source_file` | Last file applied; each file's name, checksum and status |
| `extraction_task` | `paper_id`, `abstract_hash`, `extractor_id`, `status` (`queued`, `leased`, `done`, `failed`, `out_of_scope`), `attempts`, `lease_until` |
| `release`, `release_item` | Release id, kind (`full`, `removals`), status, data date; the published content of each paper |
| `audit_event` | Entity, action, actor, time, before and after. Append-only; no abstract text |
| `private.source_record` | `paper_id`, source, abstract text, `abstract_hash`, raw record, fetched time |
| `private.finding_evidence` | `finding_id`, `supporting_sentence` |
| `private.extraction_response` | Raw model output, tokens, cost |

**Constraints**

| Id | Requirement |
|---|---|
| DAT-01 | A paper has at least one PMID or DOI. It may hold several per scheme, with exactly one primary. |
| DAT-02 | `(paper_id, content_hash)` is unique on `finding`. |
| DAT-03 | Each region link has exactly one of `region_id` and `unmapped_reason`, and has wording or a coordinate. `side_basis` is `stated`, `bilateral`, `unspecified` or `midline`. Parsed `x`, `y`, `z` are all present or all absent; `coordinate_text` is always kept. `coord_space` is `mni`, `talairach` or `unknown`. |
| DAT-04 | `method` is one of `structural_mri`, `fmri`, `diffusion_mri`, `other_mri`, `other`. |
| DAT-05 | A database rule stops the `ingest` role from changing or deleting a reviewed (`approved` or `rejected`) finding, its regions or its evidence. It may set only `recheck_reason` or, once built, enriched fields. |
| DAT-06 | Region ids are never reused and never change meaning. A new atlas release gets a new prefix. |
| DAT-15 | `original_text` is the region phrase only: at most 80 characters and never a whole sentence. `coordinate_text` has the same limit. Longer text fails validation. |

**Finding states**

| From | To | By | When |
|---|---|---|---|
| (new) | `pending` or `suppressed` | import | `suppressed` only under IMP-15 |
| `pending` | `approved` | owner | Approve, or edit then approve |
| `pending` | `rejected` | owner | Reject |
| `pending` | `superseded` | import | A newer extraction no longer contains it |
| `pending`, `suppressed` | `superseded` | batch undo | The batch that added it is undone |
| `superseded` | `pending` | import or batch undo | The same hash returns, or the batch that replaced it is undone. IMP-15 is checked first |
| `suppressed` | `pending` | owner | Restore |
| `approved` | `approved` | owner | Edit, or confirm after a recheck |
| `rejected` | `rejected` | owner | Confirm after a recheck |
| `approved` | `rejected` | owner | Withdraw |
| `rejected` | `pending` | owner | Reopen |
| `approved`, `rejected` | previous state | owner | Undo a review action before the session ends, restoring all previous values |

- **DAT-07** Every other transition fails. Skip sets `skipped_at` without changing the state. Any owner decision clears `recheck_reason`.
- **DAT-08** Rows are deleted only by a takedown, or 90 days after being superseded. Batch undo works only within those 90 days.
- **DAT-09** There is no automatic approval state, and model confidence is not stored.
- **DAT-10** A paper is **eligible** when it is active, not retracted, not removed and not merged. A finding is **publishable** when it is `approved`, its paper is eligible and it has a mapped region. It is **public** once it is in the live release.

**Region mapping**

The model names a term from a closed vocabulary plus a side; Rust turns that into region ids.

| Paper says | Stored |
|---|---|
| "left hippocampus" | `dk:17`, `stated` |
| "bilateral hippocampi" | `dk:17` and `dk:53`, `bilateral` |
| "hippocampus", no side | Both, `unspecified`; shown as "side not stated" |
| "left CA1" | `jb:283`, `stated` |
| A region with no side, such as the brain stem | Its one id, `midline` |
| "left anterior hippocampus" | `dk:17`, match type `subdivision`; always labeled "paper says: left anterior hippocampus" |
| "prefrontal cortex", "medial temporal lobe" | Unmapped, `too_broad` |
| A structure in neither atlas | Unmapped, `not_in_atlas` |
| Coordinate without a usable name | Unmapped, `coordinate_only`; coordinate kept |

- **DAT-11** Match types are `name`, `subdivision` and `none`; `coordinate` is reserved. Unmapped wording is stored and counted.
- **DAT-12** If a term exists in both atlases (entorhinal cortex), store the Desikan-Killiany region **[P]**.

**"Part of" table.** A finding on the child also appears on the parent, marked "via CA1". It never runs the other way: a hippocampus finding does not light CA1.

| Child (Julich-Brain) | Left | Right | Parent (Desikan-Killiany) |
|---|---|---|---|
| CA1 | `jb:283` | `jb:284` | Hippocampus: `dk:17`, `dk:53` |
| CA2 | `jb:281` | `jb:282` | Hippocampus |
| CA3 | `jb:269` | `jb:270` | Hippocampus |
| Dentate gyrus (DG) | `jb:279` | `jb:280` | Hippocampus |
| Subiculum | `jb:273` | `jb:274` | Hippocampus |
| Amygdala LB | `jb:7` | `jb:8` | Amygdala: `dk:18`, `dk:54` |
| Amygdala CM | `jb:9` | `jb:10` | Amygdala |
| Amygdala SF | `jb:11` | `jb:12` | Amygdala |

- **DAT-13** The owner checks each row's anatomy and records it in `docs/decisions/part-of-check.md`, which sets `checked_at`. Until then the row is off: no "via" link, count or lit region comes from it. Leave these unlinked as uncertain: prosubiculum, presubiculum, parasubiculum, transsubiculum, HATA, and amygdala VTM and MF.
- **DAT-14** Other cross-atlas links use `region_overlap`, marked "via overlap", only when the source region's share is at least 0.5 on **both** sides of the brain, with the same partner on each. Exclude every region named in the table or in DAT-13, and all GapMap areas.

## 4. Import, extraction and changes

### Fetching

| Id | Requirement |
|---|---|
| IMP-01 | **Manual gate.** No PubMed bulk download (baseline or update files) happens until the owner has personally read and accepted NLM's terms: the [README](https://ftp.ncbi.nlm.nih.gov/pubmed/baseline/README.txt), which reportedly treats downloading as acceptance, and the [data terms](https://www.nlm.nih.gov/databases/download/terms_and_conditions.html). The owner then writes `docs/decisions/nlm-terms.md` with name, date, the terms' address, and whether they allow LIC-05. No script, CI step, default or Claude Code session may create that record or accept for the owner. The bulk schedule stays undeployed until then. |
| IMP-02 | The extraction test and pilot fetch small sets through E-utilities. Send `tool` and a contact email. Stay under 3 requests a second without a key, 10 with one. Run series of over 100 requests at weekends or 9 pm-5 am Eastern. |
| IMP-03 | Selection is a versioned rule: hippocampus or subfield terms plus MRI terms in title, abstract or MeSH, excluding animal-only records, reviews, and notices about other papers **[P]**. When unsure, include; extraction may return `out_of_scope`. |
| IMP-04 | Bulk mode loads the yearly baseline, then update files in order, over verified HTTPS from the configured NLM host only. Verify each checksum. Stream the XML with entity expansion off. |
| IMP-05 | The checkpoint covers metadata, notices, deletions and queued extraction tasks, all idempotent. It advances when all are committed; extraction is separate. A run applies every unapplied file in order, so a skipped day is caught up. Each year's files form their own sequence. A missing file number stops the sequence and raises an alert; the owner may mark it skipped. While a file is missing or skipped, or a baseline is loading, refresh stored papers' notices through E-utilities. |
| IMP-06 | **Baseline deletions.** Compare only after every listed baseline file and every later update file is applied, and the record total is at least 99% of the previous baseline's, if there was one **[P]**. Otherwise alert and compare nothing. List stored PMIDs found in none of those files, except papers fetched after the newest file. Mark them deleted only after the owner confirms. `DeleteCitation` always applies at once. |
| IMP-07 | Within a file, a PMID's last record wins. Ignore older `source_updated_at` values. PubMed details beat other sources. |

### Retraction, correction and deletion

| PubMed signal | Effect |
|---|---|
| `RetractionIn`, a retracted publication type, or a retraction notice pointing at a stored paper | `notice = retracted` |
| `RetractedandRepublishedIn` | `retracted`; the new paper is separate |
| `ExpressionOfConcernIn` | `concern`: stays public with a label, `recheck_reason` set |
| `ErratumIn`, `CorrectedandRepublishedIn` | `corrected`: stays public with a label, `recheck_reason` set |
| `DeleteCitation` | `source_status = deleted` |

These are `CommentsCorrections` `RefType` values from the [2024 DTD](https://dtd.nlm.nih.gov/ncbi/pubmed/doc/out/240101/att-RefType-c.html). Publication-type strings (match both "Retraction Notice" and "Retraction of Publication") and the structure of `DeleteCitation` are **[U]**: check the current DTD and known retracted papers. ESearch returns only the first 10,000 matches, so split larger queries by date.

| Id | Requirement |
|---|---|
| IMP-08 | Notices and deletions commit first, matched on the source's own id. No identifier conflict, invalid region or held batch may block them. Ignore signals about papers not stored; a newly selected paper brings its own notices. |
| IMP-09 | If a public paper became ineligible or gained a notice, `import` starts `publish-removals` **before** any extraction. A daily scheduled run covers a failed start. |
| IMP-10 | Imports may raise a notice, never lower one. A signal that disappears, or a deleted PMID that returns, is flagged for the owner (REV-08). |
| IMP-11 | Takedown is an owner command. It deletes the paper's findings, evidence, source record and model responses, scrubs its text from `audit_event`, `batch_change` and `release_item`, blanks its title, sets `removed_at`, adds its identifiers to the removal list (SEC-13), and starts a removals release. The erasing is done by a database function owned by `migrator`, callable only by `review`. Imports report such papers as `blocked`. |

### Extraction

| Id | Requirement |
|---|---|
| EXT-01 | Extract only for eligible papers that are new, have a changed abstract hash, were requeued by the owner, or need an extractor version the owner chose. If the abstract changed, set `recheck_reason` on the paper's approved findings. |
| EXT-02 | One paper per model call, with no tools or secrets. Abstract text is marked as data, and output is forced to a schema. |
| EXT-03 | The model returns only a scope verdict and, per finding, statement, method, null result, supporting sentence, region term, side, wording and coordinate. It cannot set ids, state or source. |
| EXT-04 | The model client sits behind a small trait. An official Rust SDK was reported in beta **[U]**. |
| EXT-05 | The supporting sentence and each region's wording must occur in the abstract, after whitespace and Unicode normalization. Otherwise drop and count the finding. |
| EXT-06 | Text is plain: length limits, no markup, no control or direction-changing characters, no links. PMIDs are digits only; DOIs match a pattern. |
| EXT-07 | Statements use new words. Flag any that share eight or more consecutive words with the abstract **[P]**. |
| EXT-08 | A failed or truncated reply leaves existing findings untouched and never means "no findings". Retry at most three times, then mark the task `failed`. |

### Applying a batch

| Id | Requirement |
|---|---|
| IMP-12 | All writes go through one `ingest` function that builds a plan, checks limits, then applies one transaction per paper. One bad paper does not block others. |
| IMP-13 | `content_hash` is SHA-256 over a canonical form of a **fixed list**: statement, method, `null_result`, and the **sorted** region links (`region_id`, `side_basis`, `unmapped_reason`, `original_text`, `coordinate_text`). New fields never join it. Owner edits do not change it. |
| IMP-14 | A paper's extraction is its full set. Equal hashes stay as they are, new ones enter as `pending` (subject to IMP-15), and missing `pending` ones become `superseded`. Omitted findings mean "no change". |
| IMP-15 | **Rewording.** `proposal` and `sentence_hash` (of the normalized supporting sentence) never change. A new finding from the same paper that matches a rejected proposal on hash, or on sentence hash, region set and null flag, is stored as `suppressed`: hidden from the queue, but listed where the owner can check and restore it. One that matches an approved proposal the same way is `pending`, flagged "similar to approved". A different supporting sentence escapes this; REV-05 is the backstop. |
| IMP-16 | Hold the plan for the owner if it would supersede over 20% of its papers' pending findings (minimum 10), or change over 20 titles **[P]**. Holding never stops later files. Applying a held plan rechecks each paper and skips any changed since. Notices and `DeleteCitation` are never held; more than 10 in a run raises an alert **[P]**. |
| IMP-17 | If a record matches two stored papers, or its DOI conflicts, report `identifier_conflict`. Change no identifiers and extract nothing from it until the owner resolves it. |
| IMP-18 | **Enrich** (specified now, built with the first new field) adds allow-listed non-hashed values by `finding_id`. It never changes state, records the extractor in `finding_field_status`, and leaves `checked_at` empty, so the value stays hidden until checked. |
| IMP-19 | **Undo** is an owner command that reverses a batch from `batch_change`: additions, superseding, titles and enriched values. Findings reviewed since stay as they are, with `recheck_reason` set; anything else changed later is skipped and reported. Extract those papers again only if the owner requeues them. Undoing notices is a separate option; restored papers return only at the next full publish. |

## 5. Review tool

| Id | Requirement |
|---|---|
| REV-01 | List pending findings grouped by paper, plus findings needing a recheck, with counts. Exclude ineligible papers. Skipped papers move to the end. Findings with no mapped region are behind a filter. A separate "Hidden automatically" list shows each suppressed finding beside the rejected one it matched, with **restore**. |
| REV-02 | Show title, year, PubMed link, notice, the abstract with the supporting sentence highlighted, the proposal, flags, and the regions lit on the brain. The abstract is plain text, with control and direction-changing characters shown visibly and nothing auto-linked. |
| REV-03 | Actions: **approve**, **edit then approve**, **reject**, **skip**, confirm (for rechecks), and undo the last action, all by keyboard. Publishing ends the session and its undo history; after that, withdraw or reopen. |
| REV-04 | Editing covers statement, method, null result, regions and side. |
| REV-05 | Earlier approved, rejected and suppressed findings from the same paper appear beside new ones. |
| REV-06 | Saves check `row_version`; a stale save is refused with the current values shown. Every action writes an `audit_event`. |
| REV-07 | **Publish** ends the session. It shows findings added, changed and removed, and asks for confirmation; if over 20% of public findings would change or disappear, the owner must type the number **[P]**. It starts `publish-full` with the owner's own short-lived cloud sign-in and reports the result. |
| REV-08 | The owner can apply or discard held batches, confirm baseline deletions, requeue papers, resolve conflicts, lower notices, restore deleted papers, mark a missing file skipped, and undo a batch after a preview. Each is audited. These may start as `atlas-review` commands. |
| REV-09 | The server binds to `127.0.0.1` only, and `Host` must equal `127.0.0.1:<port>`. A random per-launch token arrives in the address fragment; **every** API request, reads included, carries it in a custom header. No cookies. State changes are JSON `POST`s whose `Origin` equals the tool's own; an absent one is refused. `GET` changes nothing. No CORS headers; `no-store`; SEC-06 policy. Never served by a development server. |
| REV-10 | It uses the `review` database role over verified TLS. Its password lives in the operating system's credential store. |

## 6. Publishing and loading

| Path under `/data/` | Contents |
|---|---|
| `manifest.json` | `schema_version`, `license`, `release_id`, `published_at`, `data_through`, atlas version, file list with hashes |
| `releases/{id}/counts.json` | Per region: papers, findings, null results, and papers via other regions |
| `releases/{id}/mapping.json` | Paper id to region ids |
| `releases/{id}/regions/dk-17/1.json` | Findings for a region, newest first, 200 per page, with paper details |
| `releases/{id}/papers/{shard}.json` | Papers with all their public findings, 500 ids per shard |

| Id | Requirement |
|---|---|
| PUB-01 | A **full** release contains every publishable finding and happens only when the owner publishes. |
| PUB-02 | A **removals** release copies the live release from `release_item`, drops ineligible papers and updates notice labels. Before going live it fails and alerts unless every finding is identical to one in the live release. It needs no approval and is never held. With nothing to change, it writes nothing but records a successful check. Withdrawn findings leave at the next full release. |
| PUB-03 | Write all files, verify them, then replace `manifest.json` last. A failed publish leaves the live release unchanged. Publishes take turns through a renewed database lease; a waiting one starts from the release then live. Just before replacing the manifest, recheck eligibility and notices and rebuild if they changed. Replace it only if it is still the one the publish started from. After releasing the lease, check again and run a removals release if needed. |
| PUB-04 | Published fields are an allow-list. Per finding: id, statement, method, null result, region links with wording and coordinate, `via`, and checked extra fields. Per paper: id, title, journal, year, PMID, DOI and notice. Nothing else. |
| PUB-05 | Null results are counted separately and flagged. |
| PUB-06 | The manifest is not cached; release files are cached for at most 10 minutes. After every release, delete earlier folders within 15 minutes, so removed content cannot be fetched from old addresses. |
| PUB-07 | **Rollback** is an owner action confirmed as in REV-07. It publishes a **new** release holding the findings of an earlier full set that are still publishable, with their current approved text and notices. Never point the manifest at an old folder. Keep the last three full sets plus the live one. |
| PUB-08 | The manifest lists mapping files with their id ranges: one file up to about 100,000 papers, several above that, in the same format. |
| PUB-09 | These files are not a stable public interface, and the site says so. |
| PUB-11 | `publish-full` leaves out papers on the removal list (SEC-13) and fails if it cannot read the list. A removals release goes ahead without it, since it only takes content away. |

Example region file (invented content):

```json
{"schema_version": 1, "region_id": "dk:17", "next": null,
 "papers": {"1042": {"title": "Example", "journal": "Example J", "year": 2024, "pmid": "99999901", "doi": null, "notice": "none"}},
 "findings": [{"id": 9, "paper_id": 1042, "statement": "CA1 volume was lower in patients.", "method": "structural_mri", "null_result": false,
   "via": {"region_id": "jb:283", "kind": "part_of"},
   "regions": [{"region_id": "jb:283", "side_basis": "stated", "match_type": "name", "original_text": "left CA1", "coordinate_text": null}]}]}
```

**Loading**

1. Load `regions.json`, the manifest and the counts. The table works from here, before the 3D model arrives.
2. Load `brain.glb` (7 MB), then the mapping in the background.
3. Selecting a region loads its first page; more pages load on request.
4. Selecting a paper lights its regions from the mapping and loads its shard.
5. If a data file is missing, reload the manifest and retry once.

**PUB-10** The site supports the current and previous `schema_version`. For any other, it shows "The site is being updated. Reload the page." If published data cannot load, the atlas still works and says findings are unavailable.

## 7. Frontend

### Screens

| Screen | Content |
|---|---|
| Atlas | Brain, region table with counts, atlas tabs, search, side filter, existing view buttons |
| Region panel | Size, findings, null results shown separately, "via" labels |
| Paper panel | Citation, PubMed and DOI links, notice, findings, all regions lit |
| About | Method, checking process, limits, sources, licenses, data date, contact |
| Review (local only) | Section 5 |

| Id | Requirement |
|---|---|
| UI-01 | Design and build these public states: loading; no findings yet; no search results; only "via" findings; data unavailable; page updating; loading more failed; model failed; no WebGL; side not stated; both sides reported; part of a region ("paper says"); null result; corrected; expression of concern; wording not mapped; paper not available. Review states: empty queue; recheck; similar finding; save conflict; database unavailable; held batch; undo preview; publish confirm, running and failed. |
| UI-02 | Every public finding links to its paper and says that a person checked it against the abstract. Never imply that it is proven or clinically usable. |
| UI-03 | An address for a removed or retracted paper shows only "This paper is not available. It may have been retracted or removed." |
| UI-04 | Existing addresses such as `#dk-17` keep working. Papers use `#paper-1042`. |
| UI-05 | External text is rendered as text only. `dangerouslySetInnerHTML` and `innerHTML` are banned by lint. |

### Refactoring `js/app.js`

- **UI-06** Extract a TypeScript `BrainScene` class with no React and no table code: `load()`, `setAtlas(atlas)`, `select(regionIds, options)`, `setView(view)`, `setSeeThrough(on)`, `setColorAll(on)`, `onPick(callback)` and `dispose()`. `select` accepts **several** regions; the prototype lights only one.
- **UI-07** `dispose` stops the animation loop, resize observer and listeners, and frees geometries, materials and the renderer. Mounting twice, as React's development mode does, leaves one canvas and one loop.
- **UI-08** First bundle Three.js 0.147, with screenshot tests of fixed views. Upgrade it later, separately.
- **UI-09** Preserve behavior: coordinate conversion, buried-region see-through, hemisphere ghosting, click versus drag, reduced motion, and rendering only when something changes.
- **UI-10** React owns selection, table, panels and address. The scene receives state and reports picks. No React Three Fiber.

### Accessibility

- **A11Y-01** Target WCAG 2.2 AA: automated checks in CI, plus a manual keyboard and screen-reader pass before launch.
- **A11Y-02** The table is the full keyboard route; nothing depends on the canvas. Keep arrow-key movement, add `aria-sort`, and announce selection and result counts.
- **A11Y-03** Never use color alone. Null results, "via" links and notices need text or an icon. Honor reduced motion and 200% zoom.

### Design brief for the Figma team

Start fresh. The prototype is a reference for behavior, not style. The audience is researchers, students and curious readers; the tone is calm and factual, and the brain is the main object.

1. **Deliver:** foundations (color, type, spacing, focus, motion), components, then the five screens with every UI-01 state. Public screens cover phone, tablet and desktop; review is desktop only.
2. **Components:** region row, finding and null-result cards, notice banner, side and "via" labels, paper header, count badge, tabs, search, filter, view toolbar, messages, and review actions.
3. **Constraints:** contrast over the brain, long region names such as "HC-Presubiculum (Hippocampus)", 500-character statements, and lists of hundreds of findings.
4. **Tokens:** use Figma variables. Export them by plugin and submit `design/tokens.json` by pull request.
5. **Order:** review designs are approved before M3, public designs before M4.

- **UI-11** CI turns `design/tokens.json` into CSS variables. No Figma credential in CI, and no Variables REST API, which needs an Enterprise plan.
- **UI-12** Nothing may depend on Code Connect. [Figma's documentation](https://developers.figma.com/docs/code-connect/) lists Professional with a Dev or Full seat, but not Starter, and a [support reply](https://forum.figma.com/ask-the-community-7/code-connect-on-the-professional-plan-docs-say-it-s-supported-but-there-s-no-code-connect-token-scope-and-mappings-are-rejected-59258) says Professional cannot create mappings through Figma's MCP server.
- **UI-13** Components are developed in Storybook or similar. Designers contribute by pull request from forks, whose workflows need the owner's approval to run. The owner never opens or deploys a fork-built artifact; previews are rebuilt from the reviewed commit by a workflow on `main`, to a separate origin, without production secrets.

## 8. Security, DevSecOps, cost and licenses

### Application security

| Id | Requirement |
|---|---|
| SEC-01 | The review tool cannot be reached from any network (REV-09, REV-10). |
| SEC-02 | No automatic approval. Batch limits live in the shared library (IMP-12, IMP-16). |
| SEC-03 | Log every deletion, title change and notice with before and after. Write down and rehearse "revoke key, undo batch N". |
| SEC-04 | Prompt-injection defenses: EXT-02, EXT-03, EXT-05, EXT-06. Test with invented abstracts containing instructions, links and markup. |
| SEC-05 | Text rules apply on input and at publish. Links use fixed prefixes. Markup in a finding displays as text in both apps. |
| SEC-06 | Content security policy: `default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`. Permitted additions, only where a test shows the need: `blob:` in `img-src`, `connect-src` and `worker-src`; `'wasm-unsafe-eval'`. Never `'unsafe-inline'` or `'unsafe-eval'`. A browser test fails on any violation. Send `nosniff`. Self-host Three.js and the font. |
| SEC-07 | Database roles: `migrator` (owner), `ingest`, `review`, `publish` (reads non-private tables, writes only release tables) and `backup` (read-only). Runtime roles are never the owner. `ingest` inserts findings only as `pending` or `suppressed` and cannot set `approved`, `rejected` or `reviewed_at`. No other role writes release tables. `audit_event` and `batch_change` are insert-only for runtime roles, except through the IMP-11 function. Each rule has a direct-SQL test. Parameterized queries, verified TLS, statement timeouts. |
| SEC-08 | XML entity expansion is off, proved by a test, before the first import. |
| SEC-09 | Logs hold ids, counts and outcomes, never tokens, headers, abstracts or request bodies. A test checks this. |
| SEC-10 | **Backups.** Nightly dump to a private, owner-readable bucket, by an identity that can create but not delete or overwrite. A lifecycle rule deletes every version after 30 days, so deleted text, including a takedown's **[P]**, survives there for up to 30 days. Restore only to a private database, and reapply the removal list before any job runs. Test a restore at M3 and before launch, then quarterly. |
| SEC-11 | Fixed-field hash now (IMP-13); enrich with the first new field (IMP-18). |
| SEC-12 | Batch API keys (API-03): due only with that API. |
| SEC-13 | The removal list holds identifiers only, in its own private bucket with no expiry. Only the owner can write it; `import` and `publish` can read it. |

### Pipeline

| Id | Requirement | Due |
|---|---|---|
| OPS-01 | Two-factor sign-in. `main` needs a pull request and passing checks; no force-push or bypass. | M0 |
| OPS-02 | Actions get a read-only token by default and are pinned to a commit. No `pull_request_target`. Fork pull requests get no secrets. | M0 |
| OPS-03 | Secret scanning with push protection, and a secret scan in CI. | M0 |
| OPS-04 | GitHub signs in to Google Cloud with short-lived OIDC that accepts only this repository's numeric id and a protected environment. Jobs that build or run dependency code hold no credentials; a separate job deploys the digest. CI never holds a model key or database password. Runtime secrets live in the cloud secret store; any Cloudflare token has the narrowest scope. | M1 |
| OPS-05 | Rust: format, `clippy` with warnings as errors, tests, `--locked`, `cargo deny`. | M0 |
| OPS-06 | TypeScript: `npm ci` without install scripts, type check, lint, tests, audit, license allow-list. | M1 |
| OPS-07 | Schema drift check (ARC-06). Dependabot for Actions, Cargo and npm. | M1 |
| OPS-08 | Minimal non-root image, base pinned by digest, vulnerability scan, deploy by digest. | M2 |
| OPS-09 | Cloud settings and caps as code, with the plan shown in the pull request. | M2 |
| OPS-10 | Staging has its own database, bucket, credentials and `noindex` site. Reviews are kept in the production database; staging is a disposable copy, recreated for each pilot publish, at least every 30 days, and after any takedown. Production code deploys only after the owner checks staging and approves. | M3 |
| OPS-11 | Migrations run as a separate approved step (section 10). | M2 |
| OPS-12 | Alerts: job failure, no successful import for 48 hours **[P]**, COST-06, held batch, unusual notice count, incomplete baseline, budget. | M5 |
| OPS-13 | Later: CodeQL, workflow linter, infrastructure policy scan, image provenance, signed tags. | After M5 |

### Cost limits

The owner's cap is **$25 a month in total**, for hosting and the language model. At a limit, the service stops rather than bills.

| Id | Limit |
|---|---|
| COST-01 | Keep the Worker on [Cloudflare's Free plan](https://developers.cloudflare.com/workers/platform/pricing/) (100,000 requests a day), failing closed: the site then says findings are unavailable. As the only route to the bucket, it should keep reads within [R2's free](https://developers.cloudflare.com/r2/pricing/) 10 million a month and 10 GB. Confirm the behavior at the limit **[U]**. |
| COST-02 | Cloud Run jobs: one task, one retry, 1 vCPU, 1 GiB; timeouts of 30 minutes for `import` and 10 for the others **[P]**. If import, removals and backup each ran daily, hit every timeout and retried, they would use about 180,000 vCPU-seconds a month, equal to the [free allowance](https://cloud.google.com/run/pricing); whether it applies to jobs is **[U]**. A yearly baseline load needs its own longer job. |
| COST-03 | Neon: fixed maximum compute, starting on [Free](https://neon.com/pricing) (1 GB, 100 compute-hours). A paid plan is an owner decision, within the hosting share. |
| COST-04 | Model: a monthly limit at the provider equal to the model share and a lower one in the app; at most 200 papers a run; capped output tokens, including any reasoning. When reached, extraction stops but notices, deletions and removals continue. |
| COST-05 | A budget alert at each vendor. Alerts never replace a cap. |
| COST-06 | A database or job cap also stops removals. Alert if no removals check has succeeded for 36 hours **[P]**. An owner switch that needs no database makes the Worker answer "data unavailable". |
| COST-07 | Split **[P]**: **$15 model, $10 hosting** (database, storage, jobs, domain). The two may never add up to more than $25. If hosting reaches its share, turn on the COST-06 switch and pause the schedules. Automate this from billing alerts where the vendor allows; otherwise the owner does it on the alert **[U]**. Billing data can lag. |

Model prices per million tokens, input/output, read 25 December 2026 from [Anthropic's pricing page](https://platform.claude.com/docs/en/about-claude/pricing). Its Batch API costs half.

| Model | API id | Price | Estimate per 1,000 papers* |
|---|---|---:|---:|
| Haiku 5.5 | `claude-haiku-5-5` | $0.10 / $0.50 (prompts up to 100,000 tokens) | $0.60 |
| Sonnet 5.6 | `claude-sonnet-5-6` | $2 / $10 | $12 |
| Opus 5.6 | `claude-opus-5-6` | $4 / $20 | $24 |

*Assumes 2,500 input and 700 output tokens per paper, a guess that excludes reasoning tokens. M0 replaces it.

**Expected model cost against the $15 share**, on the same assumption:

| Work | Haiku 5.5 | Sonnet 5.6 | Opus 5.6 | Total |
|---|---:|---:|---:|---:|
| M0 scoring, 100 abstracts, all three models | $0.06 | $1.20 | $2.40 | $3.66 |
| M0 tuning, 20 abstracts, five rounds | $0.06 | $1.20 | $2.40 | $3.66 |
| M0 extension, 50 abstracts, if needed | $0.03 | $0.60 | $1.20 | $1.83 |
| M3 pilot, 200 papers, chosen model only | $0.12 | $2.40 | $4.80 | one of these |
| Papers the share buys each month | 25,000 | 1,250 | 625 | |

- M0 should cost about $7-9 and the pilot at most about $5, so each fits in one month's share, and both together come to at most about $14.
- Hosting should cost about $0 until launch if usage stays within free plans, plus the domain (price **[U]**).
- A 10,000-paper backfill would cost about $6, $120 or $240. Sonnet would need 8 months of the share, or 4 at batch prices. Decide this in M6.

### Licenses and attribution

| Id | Requirement |
|---|---|
| LIC-01 | Keep `ATTRIBUTION.md` with the atlas files and show the credits on the About screen. Treat `regions.json`, `brain.glb` and `julich.blend` as CC BY-NC-SA 4.0: credit, state changes, non-commercial, same license. MIT covers code only. |
| LIC-02 | Before launch, confirm the Julich-Brain license on its EBRAINS page **[U]**, and read the FreeSurfer terms for fsaverage5. |
| LIC-03 | Show "Courtesy of the U.S. National Library of Medicine", the data date, and a note that it may not be the most current. Imply no endorsement. Recheck NLM's wording at the IMP-01 gate. |
| LIC-04 | Label statements as machine-drafted and checked by a person. |
| LIC-05 | **Abstract retention.** Keep abstracts, raw records and supporting sentences privately for the long term, once the owner has confirmed that NLM's terms allow it (**[U]**; needed before the M3 pilot import). If they do not, delete that text 30 days after a paper is reviewed, keep the hashes, and fetch it again when needed. The only copies outside the database are the SEC-10 backups. |
| LIC-06 | Published findings are licensed CC BY-NC-SA 4.0. State this on the About screen, in the repository and in the manifest. It covers the site's own statements and region links, not PubMed citation details or wording quoted from papers. |

## 9. Batch API for outside sources (deferred)

Build only when the first outside source exists.

| Id | Contract |
|---|---|
| API-01 | `PUT /v1/batches/{client_batch_id}`: UUID from the client, JSON body with `schema_version`, `source`, `extractor` and `papers[]`. At most 500 papers or 5 MB; one batch at a time. |
| API-02 | Same id and body returns the stored result; same id with a different body returns `409`. Ids are scoped per source. Hash the body before any version conversion. |
| API-03 | Bearer key per source: 32 random bytes, stored hashed, compared in constant time, scoped to this route and source. Two may be valid at once. Rotate yearly and on suspicion; throttle failures. |
| API-04 | Each paper has `ref`, `identifiers`, `source_status`, `notice`, `source_updated_at` and, optionally, `findings`. A deletion or notice needs only the source's own id. Omitted `findings` means no change; `[]` means none. |
| API-05 | Each finding has the IMP-13 fields plus a private `supporting_sentence`, needed for IMP-15. Clients cannot set state, confidence or publication. Everything enters as `pending` or `suppressed`. |
| API-06 | `200` returns a result per paper: `created`, `updated`, `unchanged`, `stale`, `blocked`, `held` or `error` with a code. Whole-batch errors: `400`, `401`, `413`, `429`. A repeated paper is `duplicate_in_batch`. |
| API-07 | Unknown fields produce a warning; unknown versions and enum values are rejected. |
| API-08 | A source may change only papers it supplied, and cannot raise a notice on a paper PubMed supplies. Its notices take effect at once up to a set number per source per 24 hours; above that they are held, because a stolen key could otherwise empty the site **[P]**. |
| API-09 | Run it as its own capped service with its own identity, behind Cloudflare only, with a rate limit. Generate OpenAPI then. A security review is a gate before deployment. |

## 10. Schema-change rules

| Id | Rule |
|---|---|
| MIG-01 | Migrations are forward-only SQL with fixed line endings (their checksums depend on it), applied by the `migrator` role in an approved step, never at start-up. CI applies them to an empty PostgreSQL and runs the query check. |
| MIG-02 | Expand, then contract: add, write both, fill in chunks, switch reads, stop old writes, then drop about two weeks later after a backup. |
| MIG-03 | Never change what a field or enum value means. Add a new one. |
| MIG-04 | Deploy additions in this order: database, publisher, viewer, importer. Reverse it for removals. |
| MIG-05 | Set `lock_timeout` to 5 seconds. Avoid table rewrites; add checks as `NOT VALID`, then validate. Build large indexes concurrently. |
| MIG-06 | Rehearse the first migration on real data, and every risky one, on a restored backup. |
| MIG-07 | New finding fields are nullable, stay out of `content_hash`, are tested on the labeled abstracts, and are filled by enrich with a narrow extraction. |
| MIG-08 | Raise a file's `schema_version` only for breaking changes. Keep sample files as contract tests. The viewer shows unknown enum values as "other". |

## 11. Milestones

Build in order. A milestone is done when every criterion passes and the owner agrees. Launch follows M5.

### M0. Extraction test

Build only the `extract` module, the region vocabulary and mapping, E-utilities fetch, validation and a command-line test tool.

- **EXT-09** The owner approves a one-page labeling guide, then labels 100 abstracts alone. Tune prompts on up to 20 **other** abstracts, and fix the prompt before scoring.
- **EXT-10** Run Haiku 5.5, Sonnet 5.6 and Opus 5.6 with the same prompt, schema and vocabulary. Where output differs from the labels, the owner judges it without knowing the model.
- **EXT-14** One labeler means the scores measure agreement with the owner's reading, and cannot reveal a consistent misreading. Say so in the report. As a check, the owner relabels 15 randomly chosen abstracts at least a week later **[P]**, without seeing the first labels. Report the agreement; settle differences before choosing a model.
- **EXT-11** Report, per model: correct findings, missed findings, serious errors (reversed direction, wrong null-result flag, wrong region or side), rejected output, tokens and cost per paper, with intervals.
- **EXT-12** Choose the cheapest model that passes. If none passes, stop and return to the owner.
- **EXT-13** **Pass:** each point estimate meets the table, and its 95% interval, resampled by paper, stays above 85% correct and 75% found, and below 5% serious. If only an interval fails, the owner labels 50 more abstracts and all 150 are scored.

| Measure | Required |
|---|---:|
| Proposed findings that are correct | at least 90% |
| Labeled findings that were found | at least 80% |
| Findings with a serious error | at most 2% |
| Papers with invalid output | at most 1 in 100 |

**Acceptance:** scores reproduce from saved responses; injection tests pass; no abstract is in Git; the relabeling check is reported; the owner has recorded the chosen model; actual cost per paper has replaced the estimate. **Security due:** EXT-02 to EXT-06, SEC-04, SEC-08, SEC-09, OPS-01 to OPS-03, OPS-05, and the provider limit in COST-04.

### M1. Foundations and viewer refactor

**Acceptance:**
1. All CI checks run on a pull request; a planted secret and a schema mismatch each fail it.
2. The React site matches the prototype's screenshots and behavior, with Three.js and the font self-hosted.
3. Mounting and unmounting the viewer 20 times leaves no canvas, loop or listener.
4. The table works by keyboard and with WebGL off.

**Security due:** OPS-04, OPS-06, OPS-07, SEC-06.

### M2. Database and import

**Acceptance**, each as an automated test:
1. Re-importing the same data changes nothing. A metadata change triggers no extraction.
2. A retraction commits despite a DOI conflict, an invalid region and a held batch.
3. Every SEC-07 rule holds under direct SQL.
4. All allowed state changes work, and every other one fails.
5. An over-limit batch is held while later files continue. A failed model call supersedes nothing.
6. Undo restores the earlier state, and leaves reviewed findings alone but marked for recheck.
7. A reworded rejected finding is suppressed; a reworded approved one is flagged.
8. An interrupted run resumes without skipping or repeating work.
9. A truncated baseline deletes nothing, and a complete one deletes only what the owner confirms.

**Security due:** SEC-02, SEC-03, SEC-07, SEC-11, OPS-08, OPS-09, OPS-11, COST-02 to COST-04, COST-07.

### M3. Review and publish (pilot)

**Acceptance:**
1. Before the pilot import, a backup is restored and the owner has confirmed LIC-05.
2. The owner reviews about 200 pilot papers, using every action including undo and restoring an automatically hidden finding, and publishes to staging.
3. Requests are refused with a wrong or missing `Origin`, a wrong `Host`, no token header, or from another local port. The port is unreachable from another device.
4. A scan of the published files finds no abstract, supporting sentence, or unchecked, rejected or unmapped-only finding.
5. A removals release made mid-session removes the retracted paper and publishes none of that session's approvals. `import` cannot start `publish-full`.
6. A retraction arriving at any point during a full publish is gone when both jobs finish.
7. Killing a publish midway leaves the old release live. Rollback restores no withdrawn or retracted finding.
8. A finding containing markup displays as text in the review app.

**Security due:** SEC-01, SEC-05, SEC-10, SEC-13, LIC-05, OPS-10, COST-01.

### M4. Public viewer

**Acceptance:**
1. A region lists its findings, and a paper lights all its regions.
2. A CA1 finding appears under the hippocampus as "via CA1"; a hippocampus finding does not appear under CA1. With the DAT-13 check missing, neither link nor count appears.
3. "Side not stated" lights both sides with the label. "Left anterior hippocampus" lights `dk:17` with the paper's wording.
4. Every UI-01 state matches its approved design and passes accessibility checks.
5. Mapping tests pass with one file and with several. Markup in a finding displays as text.

**Security due:** SEC-05 and SEC-06 rechecked on staging.

### M5. Automatic updates and launch

**Precondition:** the owner's IMP-01 record exists.

**Acceptance:**
1. Imports run for 14 days, recover from a skipped day, and handle a missing file.
2. A known retraction and a test deletion leave staging in the same run, and old addresses stop serving them within 15 minutes.
3. A backup restores, with the removal list reapplied. Batch undo is rehearsed on staging, including notices, then a full publish.
4. Each cap is tested or its enforcement confirmed in the vendor's console. Reaching the model cap does not stop retractions. The COST-06 alert and switch work.
5. LIC-01 to LIC-06, the manual accessibility pass and the About screen are complete.
6. No placeholder address or email remains (section 12). The owner approves staging.

**Security due:** OPS-12, COST-05, COST-06, and every SEC item except SEC-12 and the enrich part of SEC-11.

### M6. After the pilot

The owner decides what comes next from measured findings per paper, review time, rejection rate, unmapped share and cost.

## 12. Decisions and open questions

### Settled by the owner

- **Stack:** Rust, TypeScript, React; one scheduled application on Cloud Run, Neon and Cloudflare; no SQS. Public, never commercial.
- **Evidence:** findings linked to many regions; original wording kept; abstracts only, stored privately long term if NLM's terms allow (LIC-05).
- **Regions:** side not stated lights both sides; part of a region lights the whole, with the paper's wording; vague terms are recorded, not mapped. The owner checks the part-of table, which stays off until then (DAT-13).
- **Accuracy:** 90% correct, 80% found, at most 2% serious errors, with the interval rule (EXT-13). The owner labels alone (EXT-14).
- **Review:** the owner alone, locally; only checked findings are public. Reworded rejected findings are hidden automatically, and listed for restoring (IMP-15). Retractions leave at once, without review.
- **Money:** at most $25 a month in total; go offline rather than bill.
- **License:** published findings are CC BY-NC-SA 4.0 (LIC-06). Data files are not a stable interface; the mapping splits above about 100,000 papers.
- **Later:** batch API (specified now) and coordinate matching.
- **Release:** fresh Figma start, plugin tokens, pull requests only, owner approves after staging. The owner personally accepts NLM's terms.

"Owner approves after staging" is read as covering **code**. For data, REV-07 is the approval.

### Design choices and reasons

| Choice | Reason |
|---|---|
| Two release kinds (PUB-01, PUB-02) | Publishing needs approval, but retractions must not wait |
| Notices are never held, however many (IMP-16) | The owner decided retractions leave without review; an alert covers mistakes |
| Baseline deletions always need confirmation (IMP-06) | Absence is weak evidence, unlike an explicit retraction |
| One image, separate jobs (ARC-02) | The step reading untrusted text cannot publish |
| Retracted papers show a generic message (UI-03) | They leave the site completely |
| No automatic approval or confidence score (DAT-09) | An abstract could influence either |
| Token header, no cookie (REV-09) | Browsers share cookies between local ports |
| Removal list in its own bucket (SEC-13) | The 30-day backup rule would erase it |
| One function may erase log text (IMP-11) | Logs are insert-only, but takedowns must remove text |
| Rollback uses current text (PUB-07) | A corrected error cannot return |

### Open questions for the owner

Defaults are proposals **[P]**.

1. **Web address.** Placeholder: `https://ATLAS-DOMAIN.example`. Needed by M4.
2. **Contact email** for takedowns, NCBI and alerts. Placeholder: `contact@ATLAS-DOMAIN.example`. NCBI needs a real one from M0; keep it in private configuration until the owner agrees to publish it.
3. **Takedowns and backups.** May removed text survive in private backups for up to 30 days? Default: yes (SEC-10).
4. **Budget split.** Default: $15 model, $10 hosting (COST-07).

Never deploy or send a placeholder; the build and the E-utilities client must refuse them.
