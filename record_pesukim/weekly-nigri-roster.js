/* Fixed East Track / West Track rosters for the weekly practice marks sent to Nigri.
   Same boys and Nigri names as weekly-quiz/nigri-sync.js. Kept in its own file so the staging
   package can replace it with an empty stub (staging must not contain the real roster). */
window.WEEKLY_NIGRI_ROSTER = {
  rosters: {
    et: ['chaim_chaikin', 'yossi_gourarie', 'sholom_huebner', 'moshe_lapine', 'kehos_notik', 'yisroel_oirechman', 'berel_raichik', 'moshe_raichman', 'avrohom_rosenfeld', 'levi_rozmarin', 'arik_traxler', 'sholom_levertov'],
    wt: ['ari_greenberg', 'zev_rosenfeld', 'levi_schtroks', 'yisroel_aryeh_simmonds', 'leibel_vogel', 'leib_wolf'],
    // B3 ET / B3 WT Afternoon (Rabbi Hall, 23 Dec 2026): the same Nigri class as the morning ("B3 ET" / "B3 WT"). 'et' and 'wt' stay the
    // morning classes. Sholom Levertov is in both; Nissan Eber is afternoon only, so never on 'et' (names from the owner, 23 Dec 2026).
    // A boy who is not on the list is named on the screen and not sent.
    b3_et_afternoon: ['chaim_chaikin', 'yossi_gourarie', 'sholom_huebner', 'moshe_lapine', 'kehos_notik', 'yisroel_oirechman', 'berel_raichik', 'moshe_raichman', 'avrohom_rosenfeld', 'levi_rozmarin', 'arik_traxler', 'sholom_levertov', 'nissan_eber'],
    b3_wt_afternoon: ['ari_greenberg', 'zev_rosenfeld', 'levi_schtroks', 'yisroel_aryeh_simmonds', 'leibel_vogel', 'leib_wolf'],
    // B5 ET Morning (added 3 Dec 2026), from our B5 ET Morning class list. Names are written "Last First" like the B3 list; the owner
    // said these are the real boys. 'zev_rosenfeld_b5' is the B5 boy (the id has b5 only to tell him apart from the B3 WT boy).
    // Not on this list on purpose: two odd entries of the class (a single-name entry and a test entry).
    b5_et_morning: ['eliyahu_cheruff', 'binyamin_kramer', 'dovber_goldwasser', 'zelig_baumgarten', 'mendel_cohen', 'nissan_greisman', 'menachem_mendel_huebner',
      'yaakov_simcha_oirechman', 'moshe_perl', 'tzvi_perlstein', 'meir_ross', 'elimelech_rosenfeld', 'zev_rosenfeld_b5', 'itche_scheiman', 'sroli_super', 'nissi_waks'],
    // B5 ET Afternoon (added 3 Dec 2026). Same Nigri class "B5 ET" as the morning, and the same 16 boys by the same ids and names. Seven more
    // names are on the afternoon class file but are NOT here until confirmed (see the pull request): Abrams, Blachman, Greenberg, Groner,
    // Schtroks, Vogel (all also in the morning file) and Federman (morning file only).
    b5_et_afternoon: ['eliyahu_cheruff', 'binyamin_kramer', 'dovber_goldwasser', 'zelig_baumgarten', 'mendel_cohen', 'nissan_greisman', 'menachem_mendel_huebner',
      'yaakov_simcha_oirechman', 'moshe_perl', 'tzvi_perlstein', 'meir_ross', 'elimelech_rosenfeld', 'zev_rosenfeld_b5', 'itche_scheiman', 'sroli_super', 'nissi_waks'],
    // B2 ET Morning -> Nigri "B2 ET"
    b2_et_morning: [
      'shimon_baumgarten', 'moshe_birk', 'mendy_birnhack', 'tzvi_borenstein', 'moshe_brackman', 'yisroel_areh_leib_cadaner', 'shneur_zalman_ceitlin',
      'meir_shlomo_cheruff', 'yossi_fried', 'yossele_kivman', 'leivy_yitzchak_libersohn', 'avraham_yosef_lieblich', 'menachem_aharon_loewenthal',
      'eliyahu_orenstein', 'azriel_scheiman', 'zalman_silver', 'shmuel_eliezer_stiefel'
    ],
    // B2 ET Afternoon -> Nigri "B2 ET"
    b2_et_afternoon: [
      'shimon_baumgarten', 'moshe_birk', 'mendy_birnhack', 'tzvi_borenstein', 'moshe_brackman', 'yisroel_areh_leib_cadaner', 'shneur_zalman_ceitlin',
      'meir_shlomo_cheruff', 'yossi_fried', 'yossele_kivman', 'leivy_yitzchak_libersohn', 'avraham_yosef_lieblich', 'eliyahu_orenstein',
      'azriel_scheiman', 'zalman_silver'
    ],
    // B2 WT Morning -> Nigri "B2 WT"
    b2_wt_morning: [
      'chaim_nochum_baumgarten', 'shneur_zalman_blachman', 'tzvika_cohen', 'menachem_greenberg', 'mendel_gurevitch', 'sholom_dovber_katz',
      'shmuel_matusof', 'zev_richler', 'shmuly_shapiro', 'yisroel_shemtov', 'menachem_tiechtel', 'menachem_mendel_wolf', 'elimelech_zwiebel'
    ],
    // B2 WT Afternoon -> Nigri "B2 WT"
    b2_wt_afternoon: [
      'shneur_zalman_blachman', 'tzvika_cohen', 'mendel_gurevitch', 'sholom_dovber_katz', 'shmuel_matusof', 'zev_richler', 'shmuly_shapiro',
      'yisroel_shemtov', 'menachem_tiechtel', 'menachem_mendel_wolf', 'elimelech_zwiebel'
    ],
    // B4 ET 1 Morning -> Nigri "B4 ET 1"
    b4_et_1_morning: [
      'dovid_druk', 'menachem_mendel_epstein', 'meir_federman', 'binyomin_fischer', 'shmuel_huebner', 'levi_lefkowitz', 'ari_leimdorfer',
      'moshe_marrus', 'momo_refson', 'yisroel_simon', 'mendel_wilansky', 'yehuda_wilansky'
    ],
    // B4 ET 2 Morning -> Nigri "B4 ET 2"
    b4_et_2_morning: [
      'menachem_mendel_adler', 'yisroel_birk', 'yosef_borenstein', 'shmuel_fried', 'menachem_mendel_grossman', 'avraham_chaim_libersohn',
      'levi_mendelsohn', 'arye_pelman', 'aryeh_leib_rosenberg', 'yosef_yitzchak_rosenberg', 'levi_wolff'
    ],
    // B4 WT Morning -> Nigri "B4 WT"
    b4_wt_morning: [
      'levi_yitzchak_abrams', 'meir_glitsenstein', 'shimshon_hershcovich', 'zevi_holtzberg', 'yosef_matusof', 'mendel_pewzner', 'ephraim_schmukler',
      'ashi_steiger', 'levi_vogel', 'menachem_zippel'
    ],
    // B4 WT Afternoon -> Nigri "B4 WT"
    b4_wt_afternoon: [
      'levi_yitzchak_abrams', 'meir_glitsenstein', 'shimshon_hershcovich', 'zevi_holtzberg', 'yosef_matusof', 'mendel_pewzner', 'ephraim_schmukler',
      'ashi_steiger', 'levi_vogel', 'menachem_zippel'
    ],
    // B5 WT Morning -> Nigri "B5 WT"
    b5_wt_morning: [
      'menachem_mendel_abrams', 'avraham_blachman', 'yehuda_federman', 'levi_greenberg', 'tzemach_groner', 'mendel_schtroks',
      'menachem_mendel_vogel'
    ],
    // B5 WT Afternoon -> Nigri "B5 WT"
    b5_wt_afternoon: [
      'menachem_mendel_abrams', 'avraham_blachman', 'levi_greenberg', 'tzemach_groner', 'mendel_schtroks', 'menachem_mendel_vogel'
    ],
    // B6 ET 2 Morning -> Nigri "B6 ET 2"
    b6_et_2_morning: [
      'sroly_banon', 'levi_brackman', 'zacki_epstein', 'meir_friedman', 'mendel_kramer', 'menachem_mendel_libersohn', 'yisroel_loewenthal',
      'menachem_mendel_marrus', 'binyomin_pelman', 'mendel_perl', 'yisroel_chananya_raichman', 'sruly_rosenfeld', 'moshe_rothstein'
    ],
    // B6 ET 2 Afternoon -> Nigri "B6 ET 2"
    b6_et_2_afternoon: [
      'sroly_banon', 'levi_brackman', 'meir_friedman', 'menachem_mendel_libersohn', 'yisroel_chananya_raichman', 'moshe_rothstein'
    ],
    // B6 ET 1 Morning -> Nigri "B6 ET 1"
    b6_et_1_morning: [
      'yehoshua_ariel_blasberg', 'ovi_feigelstock', 'sholom_goldberg', 'sholom_dovber_havlin', 'menachem_mendel_laufer', 'mendel_lefkowitz',
      'henoch_leimdorfer', 'levi_levertov', 'sholem_libersohn', 'shneur_zalman_meretsky', 'rephael_moshe_raskin', 'menachem_wilansky',
      'levi_wilhelm'
    ],
    // B6 ET 1 Afternoon -> Nigri "B6 ET 1"
    b6_et_1_afternoon: [
      'sholom_goldberg', 'sholom_dovber_havlin', 'menachem_hecht', 'menachem_mendel_laufer', 'mendel_lefkowitz', 'levi_levertov', 'sholem_libersohn',
      'rephael_moshe_raskin', 'menachem_wilansky'
    ],
    // B6 WT Morning -> Nigri "B6 WT"
    b6_wt_morning: [
      'lipa_bitton', 'shlomo_schneur_zalman_goldman', 'moshe_greenberg', 'yosef_asher_hershcovich', 'yossef_katz', 'yitzchok_zalman_kessler',
      'daniel_shapiro', 'mottel_silverstein', 'menachem_mendel_simmonds', 'mendy_steiger', 'avraham_dovid_wilhelm', 'immanuel_zippel',
      'shneur_zalman_zwiebel'
    ],
    // B6 WT Afternoon -> Nigri "B6 WT"
    b6_wt_afternoon: [
      'lipa_bitton', 'shlomo_schneur_zalman_goldman', 'moshe_greenberg', 'yosef_asher_hershcovich', 'yossef_katz', 'yitzchok_zalman_kessler',
      'daniel_shapiro', 'mottel_silverstein', 'menachem_mendel_simmonds', 'mendy_steiger', 'avraham_dovid_wilhelm', 'immanuel_zippel',
      'shneur_zalman_zwiebel'
    ],
    // B7 ET 1 Morning -> Nigri "B7 ET 1"
    b7_et_1_morning: [
      'schneur_zalman_blesofsky', 'yaakov_bronstein', 'yisroel_aryeh_leib_bukiet', 'moshe_nochum_cadaner', 'shneur_chanowitz',
      'menachem_mendel_chernitsky', 'yisrael_greisman', 'levi_lewis', 'sholom_ber_litvin', 'yisroel_perlstein', 'menachem_mendel_rosenfeld',
      'menachem_mendel_rozmarin', 'dovi_rubenfeld', 'shaya_sosover'
    ],
    // B7 ET 1 Afternoon -> Nigri "B7 ET 1"
    b7_et_1_afternoon: [
      'schneur_zalman_blesofsky', 'yaakov_bronstein', 'yisroel_aryeh_leib_bukiet', 'moshe_nochum_cadaner', 'menachem_mendel_chernitsky',
      'yisrael_greisman', 'levi_lewis', 'sholom_ber_litvin', 'yisroel_perlstein', 'menachem_mendel_rosenfeld', 'menachem_mendel_rozmarin',
      'dovi_rubenfeld', 'shaya_sosover'
    ],
    // B7 ET 2 Morning -> Nigri "B7 ET 2"
    b7_et_2_morning: [
      'shneur_attal', 'yehuda_browd', 'menachem_mendel_ceitlin', 'sholom_freedman', 'yehuda_eliyahu_grossbaum', 'mendel_hecht', 'shmuel_hein',
      'nosson_labkowski', 'kehos_litvin', 'meir_minkowitz', 'shaya_refson', 'benny_rubenfeld', 'eli_stiefel', 'menachem_mendel_vogel_b7_et_2',
      'shneur_weinman'
    ],
    // B7 ET 2 Afternoon -> Nigri "B7 ET 2"
    b7_et_2_afternoon: [
      'shneur_attal', 'yehuda_browd', 'menachem_mendel_ceitlin', 'sholom_freedman', 'yehuda_eliyahu_grossbaum', 'mendel_hecht', 'shmuel_hein',
      'ari_junik', 'nosson_labkowski', 'kehos_litvin', 'meir_minkowitz', 'shaya_refson', 'benny_rubenfeld', 'eli_stiefel',
      'menachem_mendel_vogel_b7_et_2'
    ],
    // B7 WT Morning -> Nigri "B7 WT"
    b7_wt_morning: [
      'moishe_blachman', 'menachem_mendel_goldman', 'yosef_hecht', 'tzvi_hirsch_hilel', 'motty_holtzberg', 'shlomo_rivkin', 'ari_schmukler',
      'levi_shemtov', 'nosson_wolvovsky', 'sholom_dovber_zwiebel'
    ],
    // B7 WT Afternoon -> Nigri "B7 WT"
    b7_wt_afternoon: [
      'moishe_blachman', 'menachem_mendel_goldman', 'yosef_hecht', 'tzvi_hirsch_hilel', 'motty_holtzberg', 'shlomo_rivkin', 'ari_schmukler',
      'levi_shemtov', 'nosson_wolvovsky', 'sholom_dovber_zwiebel'
    ],
    // B8 ET 1 Morning -> Nigri "B8 ET 1"
    b8_et_1_morning: [
      'jaim_baruj_fried', 'nochum_simpson', 'menachem_mendel_feigelstock', 'shneur_zalman_gurkow', 'yacov_heidingsfeld', 'tzvi_itkin',
      'avremel_korf', 'shneor_zalman_moshe_lapidus', 'dovid_yona_raichman', 'dov_rosenblum', 'shmuel_rosenfeld', 'menachem_mendel_stiefel'
    ],
    // B8 ET 1 Afternoon -> Nigri "B8 ET 1"
    b8_et_1_afternoon: [
      'jaim_baruj_fried', 'menachem_mendel_feigelstock', 'shneur_zalman_gurkow', 'yacov_heidingsfeld', 'tzvi_itkin', 'avremel_korf',
      'shneor_zalman_moshe_lapidus', 'dovid_yona_raichman', 'dov_rosenblum', 'shmuel_rosenfeld', 'menachem_mendel_stiefel'
    ],
    // B8 ET 2 Morning -> Nigri "B8 ET 2"
    b8_et_2_morning: [
      'yisroel_bluming', 'tzemach_johnson', 'shalom_dovber_lieblich', 'boruch_shmuel_oirechman', 'menachem_mendel_schmerling', 'sholom_silberberg',
      'yehoshua_stolik', 'moshe_weinman'
    ],
    // B8 ET 2 Afternoon -> Nigri "B8 ET 2"
    b8_et_2_afternoon: [
      'yisroel_bluming', 'tzemach_johnson', 'shalom_dovber_lieblich', 'boruch_shmuel_oirechman', 'menachem_mendel_schmerling', 'sholom_silberberg',
      'yehoshua_stolik', 'moshe_weinman'
    ],
    // B8 WT Morning -> Nigri "B8 WT"
    b8_wt_morning: [
      'menachem_mendel_filler', 'gershon_grossbaum', 'levi_katz', 'mordechai_kessler', 'aizik_popack', 'shmuel_aizik_wilhelm', 'issy_yarmush'
    ],
    // B8 WT Afternoon -> Nigri "B8 WT"
    b8_wt_afternoon: [
      'menachem_mendel_filler', 'gershon_grossbaum', 'levi_katz', 'mordechai_kessler', 'aizik_popack', 'shmuel_aizik_wilhelm', 'issy_yarmush'
    ]
  },
  names: {
    chaim_chaikin: 'Chaikin Mayer Chaim', yossi_gourarie: 'Gourarie Yossi', sholom_huebner: 'Huebner Sholom DovBer',
    moshe_lapine: 'Lapine Moshe', kehos_notik: 'Notik Kehos', yisroel_oirechman: 'Oirechman Yisroel', berel_raichik: 'Raichik Berel',
    moshe_raichman: 'Raichman Moshe Tuvia', avrohom_rosenfeld: 'Rosenfeld Avrohom', levi_rozmarin: 'Rozmarin Levi',
    arik_traxler: 'Traxler Arik', sholom_levertov: 'Levertov Sholom', nissan_eber: 'Eber Nissan', ari_greenberg: 'Greenberg Ari', zev_rosenfeld: 'Rosenfeld Zev',
    levi_schtroks: 'Schtroks Levi', yisroel_aryeh_simmonds: 'Simmonds Yisroel Aryeh', leibel_vogel: 'Vogel Leibel',
    leib_wolf: 'Wolf Yisroel Arye Leib',
    // B5 ET Morning
    eliyahu_cheruff: 'Cheruff Eliyahu', binyamin_kramer: 'Kramer Binyamin', dovber_goldwasser: 'Goldwasser Dovber', zelig_baumgarten: 'Baumgarten Zelig',
    mendel_cohen: 'Cohen Mendel', nissan_greisman: 'Greisman Nissan', menachem_mendel_huebner: 'Huebner Menachem Mendel',
    yaakov_simcha_oirechman: 'Oirechman Yaakov Simcha', moshe_perl: 'Perl Moshe', tzvi_perlstein: 'Perlstein Tzvi', meir_ross: 'Ross Meir',
    elimelech_rosenfeld: 'Rosenfeld Elimelech', zev_rosenfeld_b5: 'Rosenfeld Zev', itche_scheiman: 'Scheiman Itche', sroli_super: 'Super Sroli', nissi_waks: 'Waks Nissi',
    // B2 ET
    shimon_baumgarten: 'Baumgarten Shimon', moshe_birk: 'Birk Moshe', mendy_birnhack: 'Birnhack Mendy', tzvi_borenstein: 'Borenstein Tzvi',
    moshe_brackman: 'Brackman Moshe', yisroel_areh_leib_cadaner: 'Cadaner Yisroel Areh Leib', shneur_zalman_ceitlin: 'Ceitlin Shneur Zalman',
    meir_shlomo_cheruff: 'Cheruff Meir Shlomo', yossi_fried: 'Fried Yossi', yossele_kivman: 'Kivman Yossele',
    leivy_yitzchak_libersohn: 'Libersohn Leivy Yitzchak', avraham_yosef_lieblich: 'Lieblich Avraham Yosef',
    menachem_aharon_loewenthal: 'Loewenthal Menachem Aharon', eliyahu_orenstein: 'Orenstein ELIYAHU', azriel_scheiman: 'Scheiman Azriel',
    zalman_silver: 'Silver Zalman', shmuel_eliezer_stiefel: 'Stiefel Shmuel Eliezer',
    // B2 WT
    chaim_nochum_baumgarten: 'Baumgarten Chaim Nochum', shneur_zalman_blachman: 'Blachman Shneur Zalman', tzvika_cohen: 'Cohen Tzvika',
    menachem_greenberg: 'Greenberg Menachem', mendel_gurevitch: 'Gurevitch Mendel', sholom_dovber_katz: 'Katz sholom dovber',
    shmuel_matusof: 'Matusof Shmuel', zev_richler: 'Richler Zev', shmuly_shapiro: 'Shapiro Shmuly', yisroel_shemtov: 'Shemtov Yisroel',
    menachem_tiechtel: 'Tiechtel Menachem', menachem_mendel_wolf: 'Wolf Menachem Mendel', elimelech_zwiebel: 'Zwiebel Elimelech',
    // B4 ET 1
    dovid_druk: 'Druk Dovid', menachem_mendel_epstein: 'Epstein Menachem Mendel', meir_federman: 'Federman Meir',
    binyomin_fischer: 'Fischer Binyomin', shmuel_huebner: 'Huebner Shmuel', levi_lefkowitz: 'Lefkowitz Levi', ari_leimdorfer: 'Leimdorfer Ari',
    moshe_marrus: 'Marrus Moshe', momo_refson: 'Refson Momo', yisroel_simon: 'Simon Yisroel', mendel_wilansky: 'Wilansky Mendel',
    yehuda_wilansky: 'Wilansky Yehuda',
    // B4 ET 2
    menachem_mendel_adler: 'Adler Menachem Mendel', yisroel_birk: 'Birk Yisroel', yosef_borenstein: 'Borenstein Yosef', shmuel_fried: 'Fried Shmuel',
    menachem_mendel_grossman: 'Grossman Menachem Mendel', avraham_chaim_libersohn: 'Libersohn Avraham Chaim', levi_mendelsohn: 'Mendelsohn Levi',
    arye_pelman: 'Pelman Arye', aryeh_leib_rosenberg: 'Rosenberg Aryeh Leib', yosef_yitzchak_rosenberg: 'Rosenberg Yosef Yitzchak',
    levi_wolff: 'Wolff Levi',
    // B4 WT
    levi_yitzchak_abrams: 'Abrams Levi Yitzchak', meir_glitsenstein: 'Glitsenstein Meir', shimshon_hershcovich: 'Hershcovich Shimshon',
    zevi_holtzberg: 'Holtzberg Zevi', yosef_matusof: 'Matusof Yosef', mendel_pewzner: 'Pewzner Mendel', ephraim_schmukler: 'Schmukler Ephraim',
    ashi_steiger: 'Steiger Ashi', levi_vogel: 'Vogel Levi', menachem_zippel: 'Zippel Menachem',
    // B5 WT
    menachem_mendel_abrams: 'Abrams Menachem Mendel', avraham_blachman: 'Blachman Avraham', yehuda_federman: 'Federman Yehuda',
    levi_greenberg: 'Greenberg Levi', tzemach_groner: 'Groner Tzemach', mendel_schtroks: 'Schtroks Mendel',
    menachem_mendel_vogel: 'Vogel Menachem Mendel',
    // B6 ET 1
    yehoshua_ariel_blasberg: 'Blasberg Yehoshua Ariel', ovi_feigelstock: 'Feigelstock Ovi', sholom_goldberg: 'Goldberg Sholom',
    sholom_dovber_havlin: 'Havlin Sholom Dovber', menachem_mendel_laufer: 'Laufer Menachem Mendel', mendel_lefkowitz: 'Lefkowitz Mendel',
    henoch_leimdorfer: 'Leimdorfer Henoch', levi_levertov: 'Levertov Levi', sholem_libersohn: 'Libersohn Sholem',
    shneur_zalman_meretsky: 'Meretsky Shneur Zalman', rephael_moshe_raskin: 'Raskin Rephael Moshe', menachem_wilansky: 'Wilansky Menachem',
    levi_wilhelm: 'Wilhelm Levi', menachem_hecht: 'Hecht Menachem',
    // B6 ET 2
    sroly_banon: 'Banon Sroly', levi_brackman: 'Brackman Levi', zacki_epstein: 'Epstein Zacki', meir_friedman: 'Friedman Meir',
    mendel_kramer: 'Kramer Mendel', menachem_mendel_libersohn: 'Libersohn Menachem Mendel', yisroel_loewenthal: 'Loewenthal Yisroel',
    menachem_mendel_marrus: 'Marrus Menachem Mendel', binyomin_pelman: 'Pelman Binyomin', mendel_perl: 'Perl Mendel',
    yisroel_chananya_raichman: 'Raichman Yisroel Chananya', sruly_rosenfeld: 'Rosenfeld Sruly', moshe_rothstein: 'Rothstein Moshe',
    // B6 WT
    lipa_bitton: 'Bitton Lipa', shlomo_schneur_zalman_goldman: 'Goldman Shlomo Schneur Zalman', moshe_greenberg: 'Greenberg Moshe',
    yosef_asher_hershcovich: 'Hershcovich Yosef Asher', yossef_katz: 'Katz Yossef', yitzchok_zalman_kessler: 'Kessler Yitzchok Zalman',
    daniel_shapiro: 'Shapiro Daniel', mottel_silverstein: 'Silverstein Mottel', menachem_mendel_simmonds: 'Simmonds Menachem Mendel',
    mendy_steiger: 'Steiger Mendy', avraham_dovid_wilhelm: 'Wilhelm Avraham Dovid', immanuel_zippel: 'Zippel Immanuel',
    shneur_zalman_zwiebel: 'Zwiebel Shneur Zalman',
    // B7 ET 1
    schneur_zalman_blesofsky: 'Blesofsky Schneur Zalman', yaakov_bronstein: 'Bronstein Yaakov',
    yisroel_aryeh_leib_bukiet: 'Bukiet Yisroel Aryeh Leib', moshe_nochum_cadaner: 'Cadaner Moshe Nochum', shneur_chanowitz: 'Chanowitz shneur',
    menachem_mendel_chernitsky: 'Chernitsky Menachem Mendel', yisrael_greisman: 'Greisman Yisrael', levi_lewis: 'Lewis Levi',
    sholom_ber_litvin: 'Litvin Sholom Ber', yisroel_perlstein: 'Perlstein Yisroel', menachem_mendel_rosenfeld: 'Rosenfeld Menachem Mendel',
    menachem_mendel_rozmarin: 'Rozmarin Menachem Mendel', dovi_rubenfeld: 'Rubenfeld Dovi', shaya_sosover: 'Sosover Shaya',
    // B7 ET 2
    shneur_attal: 'Attal Shneur', yehuda_browd: 'Browd Yehuda', menachem_mendel_ceitlin: 'Ceitlin Menachem Mendel',
    sholom_freedman: 'Freedman Sholom', yehuda_eliyahu_grossbaum: 'Grossbaum Yehuda Eliyahu', mendel_hecht: 'Hecht Mendel',
    shmuel_hein: 'Hein Shmuel', nosson_labkowski: 'Labkowski Nosson', kehos_litvin: 'Litvin Kehos', meir_minkowitz: 'Minkowitz Meir',
    shaya_refson: 'Refson Shaya', benny_rubenfeld: 'Rubenfeld Benny', eli_stiefel: 'Stiefel Eli',
    menachem_mendel_vogel_b7_et_2: 'Vogel Menachem Mendel', shneur_weinman: 'Weinman Shneur', ari_junik: 'Junik Ari',
    // B7 WT
    moishe_blachman: 'Blachman Moishe', menachem_mendel_goldman: 'Goldman Menachem Mendel', yosef_hecht: 'Hecht Yosef',
    tzvi_hirsch_hilel: 'Hilel Tzvi Hirsch', motty_holtzberg: 'Holtzberg Motty', shlomo_rivkin: 'Rivkin Shlomo', ari_schmukler: 'Schmukler Ari',
    levi_shemtov: 'Shemtov Levi', nosson_wolvovsky: 'Wolvovsky Nosson', sholom_dovber_zwiebel: 'Zwiebel Sholom Dovber',
    // B8 ET 1
    jaim_baruj_fried: 'Fried Jaim Baruj', nochum_simpson: 'Simpson Nochum', menachem_mendel_feigelstock: 'Feigelstock Menachem mendel',
    shneur_zalman_gurkow: 'Gurkow Shneur Zalman', yacov_heidingsfeld: 'Heidingsfeld Yacov', tzvi_itkin: 'Itkin Tzvi', avremel_korf: 'Korf Avremel',
    shneor_zalman_moshe_lapidus: 'Lapidus Shneor Zalman Moshe', dovid_yona_raichman: 'Raichman Dovid Yona', dov_rosenblum: 'Rosenblum Dov',
    shmuel_rosenfeld: 'Rosenfeld Shmuel', menachem_mendel_stiefel: 'Stiefel Menachem Mendel',
    // B8 ET 2
    yisroel_bluming: 'Bluming Yisroel', tzemach_johnson: 'Johnson Tzemach', shalom_dovber_lieblich: 'Lieblich Shalom Dovber',
    boruch_shmuel_oirechman: 'Oirechman Boruch Shmuel', menachem_mendel_schmerling: 'Schmerling Menachem Mendel',
    sholom_silberberg: 'Silberberg Sholom', yehoshua_stolik: 'Stolik Yehoshua', moshe_weinman: 'Weinman Moshe',
    // B8 WT
    menachem_mendel_filler: 'Filler Menachem Mendel', gershon_grossbaum: 'Grossbaum Gershon', levi_katz: 'Katz Levi',
    mordechai_kessler: 'Kessler Mordechai', aizik_popack: 'Popack Aizik', shmuel_aizik_wilhelm: 'Wilhelm Shmuel Aizik', issy_yarmush: 'Yarmush Issy'
  },
  // Attendance only (sync-to-nigri/index.html): the boys whose own Nigri number is in the sync service (REWARDS_CHILD_IDS), checked name
  // by name against it on 25 Dec 2026. Add a boy here only after his number from Nigri is in the service. Anyone else on a list is
  // marked on the Attendance screen and not sent. Nissan Eber is left out on purpose: his number is not known yet.
  attendanceReady: ['chaim_chaikin', 'yossi_gourarie', 'sholom_huebner', 'moshe_lapine', 'kehos_notik', 'yisroel_oirechman', 'berel_raichik', 'moshe_raichman',
    'avrohom_rosenfeld', 'levi_rozmarin', 'arik_traxler', 'sholom_levertov', 'ari_greenberg', 'zev_rosenfeld', 'levi_schtroks', 'yisroel_aryeh_simmonds',
    'leibel_vogel', 'leib_wolf'],
  // The text is also the class name Nigri knows. The Nigri class for B5 ET Morning is "B5 ET" (confirmed by the owner).
  // Both B5 ET classes are ONE class in Nigri, so both point at "B5 ET".
  classSections: {
    et: 'B3 ET', wt: 'B3 WT', b3_et_afternoon: 'B3 ET', b3_wt_afternoon: 'B3 WT', b5_et_morning: 'B5 ET', b5_et_afternoon: 'B5 ET',
    b2_et_morning: 'B2 ET', b2_et_afternoon: 'B2 ET', b2_wt_morning: 'B2 WT', b2_wt_afternoon: 'B2 WT', b4_et_1_morning: 'B4 ET 1',
    b4_et_2_morning: 'B4 ET 2', b4_wt_morning: 'B4 WT', b4_wt_afternoon: 'B4 WT', b5_wt_morning: 'B5 WT', b5_wt_afternoon: 'B5 WT',
    b6_et_2_morning: 'B6 ET 2', b6_et_2_afternoon: 'B6 ET 2', b6_et_1_morning: 'B6 ET 1', b6_et_1_afternoon: 'B6 ET 1', b6_wt_morning: 'B6 WT',
    b6_wt_afternoon: 'B6 WT', b7_et_1_morning: 'B7 ET 1', b7_et_1_afternoon: 'B7 ET 1', b7_et_2_morning: 'B7 ET 2', b7_et_2_afternoon: 'B7 ET 2',
    b7_wt_morning: 'B7 WT', b7_wt_afternoon: 'B7 WT', b8_et_1_morning: 'B8 ET 1', b8_et_1_afternoon: 'B8 ET 1', b8_et_2_morning: 'B8 ET 2',
    b8_et_2_afternoon: 'B8 ET 2', b8_wt_morning: 'B8 WT', b8_wt_afternoon: 'B8 WT'
  },
  // A class that mixes boys of two Nigri classes (B4 ET 1+2 Afternoon). It is NOT in `rosters`/`classSections` on purpose: it has no
  // single Nigri class. Each boy is sent to the Nigri class of his own morning class, found on the `parts` rosters (by id, or by the
  // same words of his name). A boy found on none of them is listed and not sent. Used by weekly-quiz/nigri-quiz-marks.js.
  splitClasses: {
    b4_et_1_2_afternoon: { title: 'B4 ET 1+2 Afternoon', parts: ['b4_et_1_morning', 'b4_et_2_morning'] }
  },
  // What the screens call each class (the two B5 ET classes must not look the same in a list). Not sent to Nigri.
  classTitles: {
    et: 'B3 ET', wt: 'B3 WT', b3_et_afternoon: 'B3 ET Afternoon', b3_wt_afternoon: 'B3 WT Afternoon', b5_et_morning: 'B5 ET Morning', b5_et_afternoon: 'B5 ET Afternoon',
    b2_et_morning: 'B2 ET Morning', b2_et_afternoon: 'B2 ET Afternoon', b2_wt_morning: 'B2 WT Morning', b2_wt_afternoon: 'B2 WT Afternoon',
    b4_et_1_morning: 'B4 ET 1 Morning', b4_et_2_morning: 'B4 ET 2 Morning', b4_wt_morning: 'B4 WT Morning', b4_wt_afternoon: 'B4 WT Afternoon',
    b5_wt_morning: 'B5 WT Morning', b5_wt_afternoon: 'B5 WT Afternoon', b6_et_2_morning: 'B6 ET 2 Morning', b6_et_2_afternoon: 'B6 ET 2 Afternoon',
    b6_et_1_morning: 'B6 ET 1 Morning', b6_et_1_afternoon: 'B6 ET 1 Afternoon', b6_wt_morning: 'B6 WT Morning', b6_wt_afternoon: 'B6 WT Afternoon',
    b7_et_1_morning: 'B7 ET 1 Morning', b7_et_1_afternoon: 'B7 ET 1 Afternoon', b7_et_2_morning: 'B7 ET 2 Morning',
    b7_et_2_afternoon: 'B7 ET 2 Afternoon', b7_wt_morning: 'B7 WT Morning', b7_wt_afternoon: 'B7 WT Afternoon', b8_et_1_morning: 'B8 ET 1 Morning',
    b8_et_1_afternoon: 'B8 ET 1 Afternoon', b8_et_2_morning: 'B8 ET 2 Morning', b8_et_2_afternoon: 'B8 ET 2 Afternoon',
    b8_wt_morning: 'B8 WT Morning', b8_wt_afternoon: 'B8 WT Afternoon'
  },
  // Same old shared key as weekly-quiz/nigri-sync.js: used only if the server refuses the owner's Google sign-in (401), exactly like the quiz.
  syncKey: '1qaz2wsx'
};
