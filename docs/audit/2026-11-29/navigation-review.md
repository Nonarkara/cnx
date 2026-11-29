# Navigation audit proposal — 29 November 2026

Status: unverified rendered geometry; do not deploy this frontend until real viewport review.

Task: see the operational map, choose evidence, and return without losing orientation.

Found in source: operational and reference/settings actions mixed in one menu; nine desk topics have equal weight; phone topic destinations require horizontal travel; a fixed-height outer phone evidence scroller creates a second scroll context; menu selection/outside/Escape does not consistently dismiss; Research advertises About as current and the back-to-map link says Manual.

Changed: group operations/help/display actions; give native disclosures a shared inspector slot, Escape/outside dismissal and visible focus restoration; replace topic strips with labelled native selectors; remove fixed outer phone evidence height; provide a map return that moves focus and respects reduced motion; align standalone page navigation with the actual destination. All topic IDs and existing tools remain.

Verified: independent source review found no blocking feature loss and identified the map focus correction, now covered by regression tests. Full clean-clone CI follows publication. No real screenshot or geometry measurement was possible because the in-app browser webview did not attach and native browser access timed out.

Required before shipping: 390x844, 768, 1024 and1440x900; Thai/English; light/dark; actual chrome/map bounds; open menu bottom reachability; every selector route; focus and expanded inspector states; long News/Search results and unavailable states. Source and build success are not visual evidence.
