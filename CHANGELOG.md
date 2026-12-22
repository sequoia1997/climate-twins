# What's new

Changes to Climate Twins, newest first. Data updates are added automatically each time the data are rebuilt.

<!-- entries -->

## 22 December 2026: today's climate, kept safe

- **The climate data behind Places can be rebuilt again.** The server for TerraClimate 1.0, the dataset that describes today's climate, has gone. The 1991–2020 averages this site uses are now kept with its code, so yearly updates and newly requested places no longer depend on it.
- **Climate twins stay put, almost without exception.** The newer TerraClimate 1.1 was tested against thousands of weather stations. It was further off for temperature and precipitation, so it does not replace today's climate. Rebuilding from the saved averages moved 29 of 2,386 twins in the default view, each to a place that matches equally well.
- **"Already happening" now uses TerraClimate 1.1** for how much each place has changed in the last ten years, so it can keep up with each new year. Some of these figures shift slightly.
- **The rainfall double-check is kept too.** The server for CHIRPS, the separate dataset that checks precipitation, does not always answer. Its 1990–2020 totals are now saved with the code as well. No figure on the site changes.
- **How it works** explains why there are two versions, with the station test and full citations. Two out-of-date figures in its list of checks are corrected.

## 22 December 2026: lighter, clearer glass

- **A new look across the whole site.** One clean typeface, the panel on the left, and the date and emissions switches in a single glass bar along the top of the map, where they work the same on Places and Organisms.
- **Less to read before the answer.** Inside the panel there are no boxes, only the question, the answer in large type with a soft glow in its map colour, and "See the details" for everything else.
- **On phones** the Places and Organisms switch floats at the top of the map, and on Organisms the date, emissions and map-view switches sit in the sheet under the answer.
- **How it works and What's new** match the maps, with the same glass bar at the top for moving around the site.
- **Fixes:** the Organisms page said there were four emissions futures to choose from; there are two. The site no longer mentions fungi, which it does not have yet. A link straight to the feedback form no longer opens the welcome on top of it. An organism photo that fails to load gets a second try before it is hidden. Area changes now read in the same units as the areas themselves.
- **Behind the scenes:** a new address for one of the cross-check datasets (CHELSA), which had moved, and small fixes to the scheduled data jobs.

## 18 December 2026: iNaturalist credit

- **Thanks to iNaturalist observers.** Many organism records are research-grade iNaturalist observations that reach the site through GBIF. The Organisms page and the methods page now say so, and each organism has a link to see it on iNaturalist.

## 18 December 2026: glass

- **The map fills the screen.** On a computer the panel now floats over the map as a frosted glass sheet, and the map's buttons, theme toggle and legend float as glass too. Places and species still centre in the part of the map you can see.
- **Phones get the same glass bottom sheet,** frosted more densely so the text stays easy to read.
- **Both halves match:** the same question size, buttons, wording and order on Places and Organisms, and both open on around 2100 with the same scenario descriptions.
- If your device is set to reduce transparency, the panel is solid instead.

## 18 December 2026: one answer first

- **Each result now opens with a single answer in large type.** Places names your town's climate twin ("most like today's climate in **Conway, SC**"), underlined in its closeness colour from the map. Organisms shows the species photo and how much land its climate is projected to cover ("**16% more land**"), underlined in the map's gained or lost colour.
- **Everything else is one tap away under "See the details":** the climate comparison, already-happening warming, sea level, confidence and other matches on Places; the figures, family tree, reliability and options on Organisms.
- **A simpler start:** the Places opening shows only the question, the search box and four places to try. The date and emissions controls appear once a place is picked (on phones they stay in the header bar), and "Request a place" is in the footer.

## 18 December 2026: one look for both halves

- **The same name and controls on both maps:** Climate Twins appears at the top of Places and Organisms alike, with a short underline in the map's own colour scale. Both pick a date with "When" and "Around 2050 / Around 2100", then an emissions future.
- **Plainer wording:** the Places boxes say "with middle emissions" instead of a scenario code, photo credits read as a sentence, and the tree shows each group's count quietly beside its name.
- **Tidier Organisms panel:** the date and emissions buttons line up, and when a range has no meaningful centre the page says so in one small line instead of a bold paragraph.

## 12 November 2026: more organisms from every recorded location

- **About 90 more organisms now learn from every place they have been recorded**, not just a published native range. They had been left on the older fit; nine in ten organisms now use all records. Maps change most for species planted or naturalised far from home, such as honey locust and black cherry in Europe.
- **Two new birds:** hooded crow and masked lapwing, whose all-records fits pass the publication rule (381 organisms in all).
- Resident birds now use all their records too; migratory birds keep their breeding-season fit, and a map checked against an independent survey is kept over one that was not.
- **One address:** www.climatetwins.org and the old workers.dev address now forward to climatetwins.org.
- The map library is updated to MapLibre 5.24.1, which fixes how map credits are cleaned before display.
- **Stricter security:** the pages now run no inline code at all, so the site's security policy can refuse any script that is not one of its own files. Nothing looks different.

## 15 October 2026: a calmer first look

- **Plain answers first, details one tap away.** Places opens with one question, a search box and four places to try. After you pick a place, the result reads like a sentence ("By around 2100, with middle emissions, Raleigh's climate is projected to feel most like Conway, SC does today"), and the confidence reasons fold behind "Why?".
- **Organisms** open straight on the result when you follow a link. The full list of organisms only appears while searching or inside a branch of the tree, each organism has one plain reliability grade with the two checks behind "Why?", and the lost/kept/gained figure folds away.
- **Labelled map dots.** The two centre-of-range dots say "Now" and "Around 2050" (or 2100), and the headline about the move stands out.
- **A welcome popup on your first visit** to each half says what the page is and how to use it, in three short steps. "What is this site?" in the panel brings it back, and the σ figure next to a match opens a plain explanation.
- **Tap an organism's photo to enlarge it**, and tap again (or press Esc) to put it back; the credit stays with the picture.
- **Send feedback** now works from the Organisms page too, and the methods page lists related climate maps worth exploring.

## 14 October 2026: models use every recorded location

- **No more "native range" restriction.** Organism maps now learn from everywhere the organism has been recorded (gardens, farms and stocked populations are still left out), so species that have spread, such as multiflora rose, black locust and the grey squirrel, show the climate they actually live in. About 100 organisms were refitted; each page says which records it used.
- **Plainer wording.** Scenarios are explained in plain language, periods read "around 2050" and "around 2100", withheld numbers say why, and there is a short note on how a map can know the future.
- **Copy link to this view** on every organism page keeps the scenario, period and map view.
- **Browse the tree of life.** The organism picker has a colourful, tappable wheel: choose a group, zoom into orders and families, then pick a species. Search still works.
- More organisms: about 40 more, chosen to spread across Africa, Asia, Europe, Oceania and South America and across plants, mammals, birds, reptiles, amphibians and insects.

## 12 October 2026: organisms and one methods page

- **Organisms.** A second half of the site shows where the climate suits a few hundred plants, animals and fungi now and later, as projected climate suitability (never a forecast). Switch between Places and Organisms at the top of the panel, and browse by group, order and family.
- **Two plain trust checks** on every organism: how well today's map fits, and whether the future map could be tested against real range changes.
- **One methods page** covers both halves, in three parts: places, organisms, then limitations, data, credits and references. The old organisms methods page redirects to it.
- The organisms map now uses the same basemap as places and repeats the world, so you can pan across the date line.

## 1 October 2026: data update
<!-- data:2026-10-01 -->

- **Rebuilt from the latest source data.** The "already happening" comparison now covers 2016–2025.
- 2,385 places, 24 climate models, sea-level projections for 1013 coastal places.

## 30 September 2026: data update
<!-- data:2026-09-30 -->

- **Rebuilt from the latest source data.** The "already happening" comparison now covers 2016–2025.
- 2,385 places, 24 climate models, sea-level projections for 1013 coastal places.

## 1 October 2026 (downscaled climate changes)

- **Projected climates now use higher-resolution, bias-corrected changes where they exist.** For the 20 of our 24 climate models that NASA's NEX-GDDP-CMIP6 dataset covers (Thrasher et al. 2022), each place's projected change in temperature, precipitation and humidity now comes from that 25 km, bias-corrected version of the model instead of the model's own 100–250 km grid, for all four scenarios. Coasts, mountains and valleys are better represented. The other four models, and anything the dataset lacks, keep the model's own change; the ensembles contain the same models as before. This takes effect with the first data rebuild after the yearly "Extreme days" job has produced the downscaled changes; that rebuild's report shows how many best matches moved and by how much. The warming-level view keeps the models' own changes (the downscaled data start in 1950, after the 1850–1900 reference). The model-resolution caution now compares the page's projection with the models' own coarse-grid changes.
- Extreme-day counts now cover all four scenarios instead of two.

## 30 September 2026 (model resolution, more sources)

- **The model-resolution caution now checks three downscaled sources.** Besides NASA's NEX-GDDP-CMIP6, each projection is repeated with the WorldClim 2.1 CMIP6 changes (global) and the AdaptWest downscaled CMIP6 changes (North America), and the worst case counts. The line under the answer, still shown only where the futures differ noticeably, now says which source(s) disagree. See "Sensitivity to model resolution" on the methods page.

## 29 September 2026 (model resolution)

- **A caution when the result depends on model resolution.** Once a year we now repeat every projection with NASA's higher-resolution, bias-corrected NEX-GDDP-CMIP6 climate changes and compare. Where the two futures differ noticeably (1σ or more, or the best match would jump a long way), the panel adds one line saying so. Most places never show it. The methods page explains what the check does and does not tell you.

## 29 September 2026

- **New: a "Warming level" view.** Instead of choosing a year and an emissions scenario, you can choose how much the world has warmed (+1.5, +2, +3 or +4 °C above 1850–1900) and see where today's climate matches that future. The view pools every scenario and model that reaches the level; the panel says how many models do and roughly when they get there. Switch between the two under "View" above the map. Sea-level projections still belong to the year-and-scenario view.
- **More simulations per model.** Each climate model's change is now the average of up to three of its runs (started from different initial conditions) instead of one, which smooths out natural year-to-year swings in the 20-year windows. Projections shift slightly for some places.
- **Extreme days.** A new "Extreme days" row in the comparison shows, for each place, how many days a year reach 35 °C (95 °F) or 30 °C, tropical nights, frost days, hot-humid days and the longest dry spell, today and around 2050 and 2100, as the median of several climate models with the range beneath. It uses NASA's daily NEX-GDDP-CMIP6 data for SSP2-4.5 and SSP5-8.5 only (the other two scenarios show the nearest one, and say so) and is refreshed by its own yearly job, so it never holds up the main data update.
- **"About this map and σ" starts closed.** The panel opens straight to the search box, and one tap on that line opens the explanation whenever you want it.
- **A simpler search box.** The prompt now just says "Search for a city or town" and fits on every screen, instead of being cut off mid-word.

## 28 September 2026

- **State, province and territory borders** now show on the map from the continent view down, as fine dashed lines that stay quieter than country borders.
- **Clearer wording when a place's best match is itself.** Places like Bethel, Alaska, whose weather already swings so much from year to year that the projected change is small by comparison, now say so plainly instead of comparing the place with itself.
- **Sea-level wording:** projections that fall (as in Juneau, where the land is still rising after the glaciers melted) now say "fall", and likely ranges that include both a fall and a rise read naturally.
- **Better centring.** Picking a place now centres the map on the arrow between it and its match, rather than stretching the view to take in more distant matches. Phones can zoom out further, so very long matches fit.
- **New map buttons.** "US / World / Reset" became two icon buttons that match the zoom buttons: 🏠 start over and 🌐 whole world.
- **This changelog.**

## 27 September 2026

- **A new home: [climatetwins.org](https://climatetwins.org).** The old address still works and forwards here, and every visit uses a secure connection.
- **Send feedback** from the bottom of the panel, from under any place's comparison, or from the methods page. Notes go privately to the author, and you can see exactly what is attached before sending.
- **Request a place** that isn't on the map. Requests are checked against the data and added by hand when the data cover them.
- **Why many tropical places have no match:** a short note in the results and a new section on the methods page.
- **Link previews and an icon:** shared links now show a card with the map, and the site has an icon in browser tabs and on phone home screens.
- **Search** opens an alphabetical list of every place, filters as you type, selects the old text when you click into it, and works with the keyboard.
- **Every search or tap now frames the place and its match.** Both sides of the Pacific draw at once when you look across the date line.
- **Hide the panel** to enjoy the map on its own, on desktop and phones, and bring it back with one tap.
- **Phones held sideways** get a map-beside-panel layout. On phones held upright, the panel became a bottom sheet you can drag, with the period and scenario always at hand.
- **Match names on the map** now include the state or country.
- **Tidier comparison table**, with values centred in their columns.

## 26 September 2026: version 10

- **Humidity.** Matching now uses dewpoint in December–February and June–August along with temperature and precipitation, so a humid place's twin is humid too. Each comparison shows how muggy it feels now, in the future and at the match.
- **Climate type, estimated hardiness zone and growing season** for every place, its future and its match.
- **Already happening:** how the last ten years compare with 1991–2020 at each place.
- **Sea level:** IPCC projections for 2050 and 2100 at coastal places.
- **Rebuilt from the original data** (TerraClimate through 2025, AdaptWest, PRISM and 24 climate models), with checks that the rebuild reproduces the previous results before anything new was added.
- **Automatic yearly updates** and a monthly check for new or corrected source data.
- **A simpler panel:** an at-a-glance table of the key numbers, with the charts one tap away.

## 25 September 2026: version 9.6

- **A graphic map key** that shows each kind of mark as it appears on the map.
- **A shorter credit line** at the bottom of the map.
- **Tidier map buttons.**

## 24 September 2026: versions 9.4 and 9.5

- **Dark mode**, with a sun/moon button, following your device's setting until you choose.
- **The methods page:** how the matching works, the data, the checks, the limitations and full references.
- **A redesigned climate comparison** with a plain-language summary and seasonal charts.
- **Month-based season names** (Dec–Feb, Jun–Aug) near the equator and in the southern hemisphere.

## Earlier

- **Version 9:** 823 world cities, including every city of a million or more outside North America and every national capital, matched against a worldwide climate map.
- **Version 8:** 789 places across the United States, Canada and Mexico.
