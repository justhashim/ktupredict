---
layout: ../../layouts/StudyGuide.astro
title: PCEOT503 Power Systems practice forecast
description: A 60-mark practice paper and study priorities for KTU EL S5, based on the syllabus and two CET internal tests.
---

# PCEOT503 Power Systems — practice forecast

**KTU 2024 scheme · Electrical and Computer Engineering (EL) · S5 · 1 December 2026**

**Evidence:** The [official PCEOT503 syllabus](https://syllabus.ktunotes.live/pceot503), the [SFI CET slides](https://asc.sficet.in/academics?dept=el&sem=s5&sub=PCEOT503) and both [CET SAC series tests](https://sac.ksucet.in/question-papers?dept=el&sem=5&subject=Power%20Systems): August 2026 (Modules 1–2) and October 2026 (Modules 3–4). Both papers were read from page images; the unrelated Power Electronics page at the end of Series 2 was excluded. No PCEOT503 university past paper or official model paper was found in the sources checked, so there is no backtested accuracy score. See the [Power Systems course page](/PCEOT503/) for topic-by-topic slide references and both sets.

**Actual exam format:** 2½ hours, 60 marks. Answer all eight Part A questions (3 marks each); in Part B, answer one 9-mark option per module. Each module is worth 15 marks. The CET internal format was different.

## What to study first tonight

| Module | First pass | Then cover as backups |
| --- | --- | --- |
| **1 · Generation and load** | A load-factor numerical with every denominator; draw a nuclear plant and explain each block. Series 1 put load calculations in **both** long choices. | Hydro/thermal, solar/wind block diagrams and trade-offs, renewable policy, BESS, CESS and thermal storage. |
| **2 · Transmission** | Nominal π ABCD and sending-end voltage; transposed-line inductance and capacitance with GMD/GMR. Series 1 offered those as opposing long choices. | Double-circuit derivation, nominal T, string efficiency/grading, Ferranti effect, SIL, corona and skin effect. |
| **3 · Faults and protection** | Per-unit base conversion, three-phase and single-line-to-ground faults; pair these with relay block diagrams. Series 2 put a fault numerical and a relay question in **both** long choices. | LL and DLG sequence connections, primary vs backup, directional/distance/differential relays, SF₆/vacuum breakers and arc extinction. |
| **4 · Load flow and stability** | Power-angle curve, swing equation and equal-area criterion. Stability took both Series 2 long choices. Also build a Y-bus and write the Gauss–Seidel update steps. | Bus types and specified/unknown quantities, steady-state vs dynamic vs transient stability, improving stability limits. The syllabus excludes Gauss–Seidel iteration numericals; it does include the admittance matrix. |

If time is short, do Questions **9, 12, 14 and 16** as full answers first. Then do the eight short questions and work through the alternate long options. Practise drawing the diagrams from memory.

**Cross-checks from EEE:** The [PCEET501 model](https://drive.google.com/file/d/14Xlxkz0l21pUx3zSjYj5PVxA8pU0Nf7J/view) supports double-circuit line parameters, insulator string voltage division and relay diagrams. The [December 2023 EET301 paper](https://drive.google.com/open?id=1BfIB6qDR4F5X8UJN5ZIhcVe-nbAVKKRe) pairs a nuclear plant diagram with load factors. The [April 2026 EET304 paper](https://drive.google.com/open?id=13Ck5UNVcTX-c0C9bVE6m0HVPgM-vfldg) asks L–G faults, Y-bus, Gauss–Seidel, the swing equation and a sudden-input equal-area problem. These are overlapping questions from other courses; study them only where they fit the EL syllabus.

Across eight papers from each older course, EET301 closely matched **11 of 22** CET question units, mainly in generation, transmission and switchgear. EET304 closely matched **5 of 22**, in faults, load flow and stability. Together they gave **16 close matches and 5 partial matches**. This comparison counts question types across both CET internals, including both choices; it does not estimate marks or university exam accuracy. The one unmatched unit was renewable-energy regulations.

## Predicted practice paper

### Part A — answer all (8 × 3)

1. Distinguish between a chronological load curve and a load-duration curve. Explain how either curve gives the energy generated over a day.
2. Explain three regulatory or policy mechanisms used to encourage renewable generation.
3. Draw the nominal T and nominal π circuits of a medium transmission line. Show where the total series impedance and shunt admittance are placed.
4. Explain the Ferranti effect and define surge impedance loading (SIL).
5. Compare distance and differential protection. State the quantities each measures and give an application of each.
6. Compare SF₆ and vacuum circuit breakers in terms of arc extinction and typical applications.
7. For a three-bus network with series impedances Z₁₂ = j0.20, Z₁₃ = j0.25 and Z₂₃ = j0.50 p.u., form Y-bus. Neglect shunts.
8. Tabulate the specified and unknown variables for slack, PV and PQ buses.

### Part B — answer one option per module (4 × 9)

**Module 1**

9. **(6)** Three consumers have connected loads of 60, 50 and 40 MW and individual peak demands of 42, 35 and 28 MW. The coincident peak is 90 MW. A 120 MW station runs 20 h/day and generates 1,800 MWh/day. Calculate demand factor, diversity factor, daily average load, load factor, plant capacity factor and plant use factor. **(3)** Sketch a nuclear power station block diagram and explain how heat reaches the turbine.
10. **(5)** Draw a grid-connected wind power system and explain the function of its main blocks, one benefit and one limitation. **(4)** Explain a battery energy storage system with a block diagram and one grid application.

**Module 2**

11. **(6)** A transposed three-phase overhead line has phase spacings 3, 4 and 5 m and solid conductor diameter 1 cm. Find inductance and capacitance per phase per kilometre, neglecting earth effects. Explain why inductance uses a different effective conductor radius. **(3)** Define string efficiency and explain how grading improves it.
12. **(6)** Derive the nominal π ABCD constants. For a balanced line with Z = 15 + j30 Ω and total Y = j0.0004 S per phase, calculate the sending-end line voltage when it delivers 20 MVA at 110 kV and 0.8 lagging power factor. **(3)** Explain why the receiving-end voltage can exceed the sending-end voltage under light load, using a phasor diagram.

**Module 3**

13. **(5)** A 40 MVA, 13.8 kV generator has X₁ = 0.18 p.u. on its own base. Convert it to an 80 MVA, 13.8 kV base and calculate the RMS current for a bolted three-phase terminal fault at 1.0 p.u. prefault voltage. Neglect resistance. **(4)** Draw and explain an induction-disc overcurrent relay.
14. **(5)** A 50 MVA, 11 kV generator has X₁ = 0.20, X₂ = 0.15 and X₀ = 0.05 p.u. on its own base. For a bolted single-line-to-ground terminal fault, convert to a 100 MVA, 11 kV base and calculate the fault current. Assume a solidly grounded neutral, 1.0 p.u. prefault voltage and negligible resistance. **(4)** Draw the block diagram and flowchart of a microprocessor-based overcurrent relay. Compare its operating principle with that of a static relay.

**Module 4**

15. **(5)** Derive the swing equation in per unit from the accelerating power of a synchronous generator. Label the accelerating and decelerating areas on a power-angle plot and state the equal-area criterion. **(4)** For E = 1.1 p.u., V = 1.0 p.u., and lossless transfer reactance X = 0.5 p.u., find the maximum transferable power, the operating angle at P = 1.1 p.u. on the stable branch, and the power margin to the steady-state limit.
16. **(5)** A generator connected to an infinite bus has Pₑ = 500 sin δ MW and initially operates at δ = 8°. A sudden permanent increase in mechanical input leaves the power-angle curve unchanged. Use the equal-area criterion to set up the equation for the limiting mechanical input and estimate the maximum allowable increase. **(4)** Outline the Gauss–Seidel load-flow procedure, including the PQ-bus voltage update and what changes at a PV bus. No numerical iteration is required.

## Checks for the numericals

- **7 · Y-bus:** take reciprocals of branch impedances first. The diagonal is the sum of incident admittances; off-diagonals are their negatives. Diagonal: −j9, −j7, −j6. Off-diagonals: Y₁₂ = j5, Y₁₃ = j4, Y₂₃ = j2, and their symmetric counterparts.
- **9 · Load factors:** total connected load = 150 MW. Demand factor = 90/150 = **0.60**; diversity = 105/90 = **1.167**; daily average = 1,800/24 = **75 MW**; load factor = 75/90 = **0.833**; capacity factor = 1,800/(120 × 24) = **0.625**; use factor = 1,800/(120 × 20) = **0.75**.
- **11 · Line constants:** GMD = (3 × 4 × 5)^(1/3) = 3.915 m. Use r′ = 0.7788r for L, because it incorporates internal flux linkage; use r for C. L ≈ **1.383 mH/km** and C ≈ **0.00835 µF/km** per phase.
- **12 · Nominal π:** A = D = 1 + ZY/2 = 0.994 + j0.003; B = Z; C = Y(1 + ZY/4). Use the receiving **phase** voltage and lagging current in Vₛ = AVᵣ + BIᵣ; multiply the magnitude by √3 for **114.84 kV** line-to-line.
- **13 · Three-phase fault:** only the positive-sequence network is used. X₁,new = 0.36 p.u.; I = 1/0.36 = 2.778 p.u. RMS magnitude ≈ **9.30 kA**.
- **14 · SLG fault:** new reactances = 0.40, 0.30, 0.10 p.u. The sequence networks are in series; I₀ = I₁ = I₂ = 1/(j0.80). Phase fault current is 3I₀, or **19.68 kA** RMS.
- **15 · Power-angle curve:** Pₘₐₓ = EV/X = **2.2 p.u.**; δ = sin⁻¹(1.1/2.2) = **30°**; power margin = **1.1 p.u.** The angle margin to the 90° steady-state limit is 60°.
- **16 · Equal area:** initial input = **69.59 MW**. At the limiting swing, δᵤ = π − sin⁻¹(Pₘ/500). Set Pₘ(δᵤ − δ₀) = 500(cos δ₀ − cos δᵤ), using radians. Pₘ ≈ **383.47 MW**, so the maximum increase is **313.89 MW** in this idealised model.

## Backups the series tests did not cover well

- **M1:** Draw hydro and thermal generation blocks. Compare the syllabus storage systems (BESS, CESS and thermal storage) by what they store and what they deliver. Prepare a solar PV flow diagram.
- **M2:** Practise the **double-circuit** GMD/GMR derivation; the internal used a single circuit. For a three-disc string with shunt-to-unit capacitance ratio 0.1, voltages from tower to line are proportional to 1 : 1.1 : 1.31; efficiency ≈ **86.77%**. Know short/medium/long line classification, corona losses, and skin effect.
- **M3:** Draw the sequence networks for LL and DLG faults. Review the directional relay and circuit-breaker arc extinction; distinguish primary protection from time-coordinated backup.
- **M4:** Explain how faster clearing, lower transfer reactance and higher excitation affect stability in the relevant cases. Practise the Gauss–Seidel equations with latest available bus voltages and the PV voltage-magnitude constraint.

## Four theory answers to rehearse

- **Generation:** Draw reactor → steam generator → turbine → alternator, with condenser and feedwater return on the steam side. Label the separate primary coolant loop for a pressurised-water reactor. Mention radioactive waste and cooling-water impacts; for BESS draw battery/racks ↔ bidirectional converter ↔ transformer/grid, with the battery-management system monitoring the cells.
- **Ferranti effect:** At no load, a nominal π load-end branch draws a capacitive current leading the receiving voltage by 90°. For a predominantly inductive line, the series reactance drop caused by this current points roughly opposite to the receiving voltage, so the sending voltage can be smaller. For a lossless three-phase line, SIL = V²(line-to-line) / √(L/C).
- **Overcurrent relay:** For an induction-disc relay, draw the CT, shaded-pole electromagnet, aluminium disc, restraining spring, moving contact and trip circuit. For the microprocessor version: CT → filter → ADC → processor compares against pickup and applies delay → trip; show both reset and trip paths in the flowchart. A static relay performs comparison and timing with analogue circuits.
- **Load flow:** Slack specifies |V| and angle; PV specifies P and |V|; PQ specifies P and Q. Start with a flat voltage guess for unknown quantities. Update PQ buses using Vᵢ = [(Pᵢ − jQᵢ)/Vᵢ* − Σⱼ≠ᵢYᵢⱼVⱼ] / Yᵢᵢ, with the latest available neighbour voltages and the previous iterate in the conjugate denominator. At a PV bus estimate Q, update the voltage, and restore the specified magnitude if Q is within limits. Repeat until voltage changes are below tolerance.

## Set 2 numerical checks

- **Q10(a):** Daily energy is **1,440 MWh** and average load is **60 MW**. Peak demand is 80 MW, so load factor is **0.75**; capacity factor is **0.60**. The duration curve orders 80, 60 and 40 MW, eight hours each.
- **Q12(a):** From tower to line, disc voltages are in the ratio **1 : 1.10 : 1.31**. String efficiency is **86.77%**. For nominal T in Q12(b), A = D = 1 + ZY/2, B = Z(1 + ZY/4), and C = Y.
- **Q13(a):** The positive- and negative-sequence networks connect at the fault and I₂ = −I₁, with I₀ = 0. The current in either faulted phase has magnitude √3/(0.25 + 0.20) ≈ **3.849 p.u.**
- **Q15(a):** Y-bus diagonal entries are **−j10, −j14.5, −j5**. Off-diagonal entries are Y₁₂ = Y₂₁ = j10, Y₂₃ = Y₃₂ = j5, and Y₁₃ = Y₃₁ = 0.
- **Q16(a):** δ₀ = sin⁻¹(0.4), and the postfault unstable angle is δᵤ = π − δ₀. Equating areas gives cos δ꜀ = cos δᵤ + 0.4(δᵤ − δ₀), with angles in radians. The critical clearing angle is **89.37°**.
