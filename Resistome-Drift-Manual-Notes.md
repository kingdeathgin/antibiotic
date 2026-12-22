# Resistome Drift manual: fact notes (write your own sentences from these)

## 1. What the game is about
- ARGs (antibiotic resistance genes): people → sewage → ocean → deep sediment
- Seawater drug levels: ng/L, ~1000x below lethal; Drug load readout ~0.02 (1.0 = damage)
- Genes formed in human guts, not ocean; sediment stores them for decades

## 2. Who you play
- tetA, tetracycline resistance gene, ~1,200 bp
- Goal = keep the gene alive, not a cell; bacteria = vehicles
- Start: inside gut bacterium (courier) flushed out of outfall, dying of salt

## 3. Four stages
1. Escape courier: ~2.5 min left; touch marine cell + hold Q (pilus/conjugation); avoid orange cells (gut bacteria); pick tan/green/violet
2. Build redundancy: feed + divide; 2 copies alive = done; press 3 to speed time; daughters = backups
3. Descend: water sinks ~1 m/day; Space to grab particle; brown fecal pellets 350–1400 m/day; pale snow 15–90; F = pumps off (no drug deep); OMZ 170–510 m, narGHI helps, take from locals with Q
4. Integrate: seafloor below 2000 m, G = splice into chromosome = win; other spliced resistance genes add to score

## 4. Controls
- WASD/arrows swim (no gliding); Shift sprint ~3x (escape flagellates); Space grab/release (snow, pellets, diatoms, plastic)
- Q move into cell / pull genes from gut bacteria; C competence (loose DNA, costs energy); F pumps (costly); X dormancy (drugs/viruses barely affect, can't feed/move)
- G splice; R drop most expensive gene (or click x); 1–4 time x1/x10/x300/x6000; M map (pulses at x300+); wheel zoom; Esc pause; H briefing
- Time won't speed up: host dying, virus inside, dormant drifting, strong drug below

## 5. Screen
- ATP 0–100 (0 = damage); Division progress + count
- Envelope damage 0–100, 100 = host dies; from drug, starving, grazer contact; heals slowly
- Warnings: grazer hunting (distance), virus inside (seconds, burst chance), gene loss risk (no drug around)
- Energy balance (+/- per second, biggest cost first); Drug load (>1.0 = damage)
- Right side: Current vehicle (host, copies nearby), Cassette (genes + cost, hover = worth it?), Mission (depth, stages, hover hints)

## 6. Things in the water
- Marine cells tan/green/violet; SAR11 gray (refuses plasmids); gut bacteria orange (die fast)
- Marine snow pale blue, slow; fecal pellets brown, fast (arrow points to nearest); diatom chains clear boxes (food, barely sink)
- Viruses purple dots (touch = infection unless on particle); flagellates/ciliates hunt (damage while touching); loose DNA pale squiggles

## 7. Genes (cost/sec; tolerance)
- tetA 0.95, tetracycline 34x, you, can't drop
- sul1 0.35, sulfonamide 70x, whole plume, cheapest
- blaTEM-1 0.62, beta-lactam 86x, outfall only
- acrAB-tolC 1.55, all 4 drugs 5–7x, drop before diving
- merA 0.42, mercury 40x, harbor/river mouth, co-selection
- qacEΔ1 0.30, biocide 24x, harbor/plastic/pen sediment
- intI1 0.50, +2 slots (4 → 6), DNA capture any depth, pollution marker
- CRISPR-Cas 0.55, virus burst chance → ~1/4
- narGHI 0.72, breathe nitrate, OMZ
- tonB* 0.20, -62% infection, -27% feeding, drop before deep
- Hosts: Vibrio tan fastest; Alteromonas green best feeder (descent); Pseudoalteromonas violet toughest, slowest; courier orange dies ~2.5 min; SAR11 gray refuses

## 8. Ocean zones
- Epipelagic 0–200 m: sunlit, most food, all the drug, particles form
- Thermocline: fast temperature drop near top
- Deep chlorophyll max ~62 m: phytoplankton, extra food
- OMZ 170–510 m, >4.2 km offshore: low O2, costs more, narGHI; violet on map
- Mesopelagic 200–1000 m (twilight): no light/drug, little food unless on particle
- Bathypelagic 1000–4000 m: cold, dark, food only from sinking particles
- Nepheloid layer: cloudy, particle-rich water above floor
- Deep sediment >2000 m: goal; slow buildup, genes last decades

## 9. Map places (offshore)
- River mouth 260 m: sulfonamide, metals
- Outfall plume 900 m: treated sewage, 3 drugs low, gut bacteria; start
- Diffuser port 900 m, 7 m across: LETHAL
- Harbor 1.6 km: boat-paint biocide, mercury
- Net-pen wake 3.2 km: fish farm, oxytetracycline
- Pellet cloud 3.2 km, 5 m: LETHAL, medicated feed
- Pen sediment 3.3 km, ~104 m deep: LETHAL, mostly biocide
- DCM 4.6 km; shelf-break nepheloid 7 km; plastisphere slick 9.1 km (faster gene transfer); whale fall 14.2 km (food); cold seep 17.6 km (methane, sulfide)
- Storm overflow: every 15 min ocean time, lasts 5; drug 7x, more gut bacteria; best time for genes
- Feed course: 16 h every 2 days; drug 6x at pens, ~1/4 between

## 10. How a host dies
- Grazed (protists kill more than antibiotics); burst by virus (~7 s, ~80% at full energy, ~14% dormant); starved; drug (3 lethal spots); courier died; gene lost (no drug, plasmid not kept; G prevents)
- Not game over if a copy exists: up to 3 daughters open water / 5 on particle; ≥8 divisions → distant relative takes over, 2x per game

## 11. Tips
- Leave courier fast (capped x10 inside); drop unused genes; pumps off past outfall; use map; ride brown pellets; avoid pen sediment; Esc to pause

## 12. Simplified
- Viruses drawn bigger; particles drift slower than real (real speed once attached); overflows/feedings sped up; ATP 0–100 abstract; numbers in published ranges but tuned; not a real place
