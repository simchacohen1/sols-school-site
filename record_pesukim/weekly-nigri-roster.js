/* Fixed East Track / West Track rosters for the weekly practice marks sent to Nigri.
   Same boys and Nigri names as weekly-quiz/nigri-sync.js. Kept in its own file so the staging
   package can replace it with an empty stub (staging must not contain the real roster). */
window.WEEKLY_NIGRI_ROSTER = {
  rosters: {
    et: ['chaim_chaikin', 'yossi_gourarie', 'sholom_huebner', 'moshe_lapine', 'kehos_notik', 'yisroel_oirechman', 'berel_raichik', 'moshe_raichman', 'avrohom_rosenfeld', 'levi_rozmarin', 'arik_traxler'],
    wt: ['ari_greenberg', 'zev_rosenfeld', 'levi_schtroks', 'yisroel_aryeh_simmonds', 'leibel_vogel', 'leib_wolf'],
    // B5 ET Morning (added 3 Dec 2026), from our B5 ET Morning class list. Names are written "Last First" like the B3 list; the owner
    // said these are the real boys. 'zev_rosenfeld_b5' is the B5 boy (the id has b5 only to tell him apart from the B3 WT boy).
    // Not on this list on purpose: two odd entries of the class (a single-name entry and a test entry).
    b5_et_morning: ['eliyahu_cheruff', 'binyamin_kramer', 'dovber_goldwasser', 'zelig_baumgarten', 'mendel_cohen', 'nissan_greisman', 'menachem_mendel_huebner',
      'yaakov_simcha_oirechman', 'moshe_perl', 'tzvi_perlstein', 'meir_ross', 'elimelech_rosenfeld', 'zev_rosenfeld_b5', 'itche_scheiman', 'sroli_super', 'nissi_waks']
  },
  names: {
    chaim_chaikin: 'Chaikin Mayer Chaim', yossi_gourarie: 'Gourarie Yossi', sholom_huebner: 'Huebner Sholom DovBer',
    moshe_lapine: 'Lapine Moshe', kehos_notik: 'Notik Kehos', yisroel_oirechman: 'Oirechman Yisroel', berel_raichik: 'Raichik Berel',
    moshe_raichman: 'Raichman Moshe Tuvia', avrohom_rosenfeld: 'Rosenfeld Avrohom', levi_rozmarin: 'Rozmarin Levi',
    arik_traxler: 'Traxler Arik', ari_greenberg: 'Greenberg Ari', zev_rosenfeld: 'Rosenfeld Zev',
    levi_schtroks: 'Schtroks Levi', yisroel_aryeh_simmonds: 'Simmonds Yisroel Aryeh', leibel_vogel: 'Vogel Leibel',
    leib_wolf: 'Wolf Yisroel Arye Leib',
    // B5 ET Morning
    eliyahu_cheruff: 'Cheruff Eliyahu', binyamin_kramer: 'Kramer Binyamin', dovber_goldwasser: 'Goldwasser Dovber', zelig_baumgarten: 'Baumgarten Zelig',
    mendel_cohen: 'Cohen Mendel', nissan_greisman: 'Greisman Nissan', menachem_mendel_huebner: 'Huebner Menachem Mendel',
    yaakov_simcha_oirechman: 'Oirechman Yaakov Simcha', moshe_perl: 'Perl Moshe', tzvi_perlstein: 'Perlstein Tzvi', meir_ross: 'Ross Meir',
    elimelech_rosenfeld: 'Rosenfeld Elimelech', zev_rosenfeld_b5: 'Rosenfeld Zev', itche_scheiman: 'Scheiman Itche', sroli_super: 'Super Sroli', nissi_waks: 'Waks Nissi'
  },
  // The text is also the class name Nigri knows. The Nigri class for B5 ET Morning is "B5 ET" (confirmed by the owner).
  classSections: { et: 'B3 ET', wt: 'B3 WT', b5_et_morning: 'B5 ET' },
  // Same old shared key as weekly-quiz/nigri-sync.js: used only if the server refuses the owner's Google sign-in (401), exactly like the quiz.
  syncKey: '1qaz2wsx'
};
