export const CATEGORIES = {
  SUSPECT: 'suspect',
  LOCATION: 'location',
  WEAPON: 'weapon',
};

export const CATEGORY_LABELS = {
  [CATEGORIES.SUSPECT]: 'Tersangka',
  [CATEGORIES.LOCATION]: 'Lokasi',
  [CATEGORIES.WEAPON]: 'Senjata',
};

export const CLUE_CARDS = [
  // Tersangka (10)
  { id: 'suspect_charles_langford', name: 'Charles Langford', subtitle: null, category: CATEGORIES.SUSPECT },
  { id: 'suspect_vincent_lance', name: 'Vincent Lance', subtitle: null, category: CATEGORIES.SUSPECT },
  { id: 'suspect_oliver_briggs', name: 'Oliver Briggs', subtitle: null, category: CATEGORIES.SUSPECT },
  { id: 'suspect_nathan_greaves', name: 'Nathan Greaves', subtitle: null, category: CATEGORIES.SUSPECT },
  { id: 'suspect_lydia_grey', name: 'Lydia Grey', subtitle: null, category: CATEGORIES.SUSPECT },
  { id: 'suspect_henry_osullivan', name: 'Henry O’Sullivan', subtitle: null, category: CATEGORIES.SUSPECT },
  { id: 'suspect_harold_vincent', name: 'Harold Vincent', subtitle: null, category: CATEGORIES.SUSPECT },
  { id: 'suspect_evelyn_carter', name: 'Evelyn Carter', subtitle: null, category: CATEGORIES.SUSPECT },
  { id: 'suspect_victor_ramirez', name: 'Victor Ramirez', subtitle: null, category: CATEGORIES.SUSPECT },
  { id: 'suspect_sandra_whitmore', name: 'Sandra Whitmore', subtitle: null, category: CATEGORIES.SUSPECT },

  // Lokasi (10)
  { id: 'location_attic', name: 'Attic', subtitle: 'Loteng', category: CATEGORIES.LOCATION },
  { id: 'location_art_gallery', name: 'Art Gallery', subtitle: 'Galeri Seni', category: CATEGORIES.LOCATION },
  { id: 'location_ballroom', name: 'Ballroom', subtitle: 'Aula Dansa', category: CATEGORIES.LOCATION },
  { id: 'location_greenhouse', name: 'Greenhouse', subtitle: 'Rumah Kaca', category: CATEGORIES.LOCATION },
  { id: 'location_master_bedroom', name: 'Master Bedroom', subtitle: 'Kamar Tidur Utama', category: CATEGORIES.LOCATION },
  { id: 'location_kitchen', name: 'Kitchen', subtitle: 'Dapur', category: CATEGORIES.LOCATION },
  { id: 'location_conservatory', name: 'Conservatory', subtitle: 'Ruang Taman Kaca', category: CATEGORIES.LOCATION },
  { id: 'location_grand_library', name: 'Grand Library', subtitle: 'Perpustakaan Besar', category: CATEGORIES.LOCATION },
  { id: 'location_wine_cellar', name: 'Wine Cellar', subtitle: 'Gudang Anggur', category: CATEGORIES.LOCATION },
  { id: 'location_smoking_room', name: 'Smoking Room', subtitle: 'Ruang Merokok', category: CATEGORIES.LOCATION },

  // Senjata (10)
  { id: 'weapon_rustic_pan', name: 'Rustic Pan', subtitle: 'Wajan Tua', category: CATEGORIES.WEAPON },
  { id: 'weapon_wood_bats', name: 'Wood Bats', subtitle: 'Pemukul Kayu', category: CATEGORIES.WEAPON },
  { id: 'weapon_revolver_gun', name: 'Revolver Gun', subtitle: 'Pistol Revolver', category: CATEGORIES.WEAPON },
  { id: 'weapon_pipe_stick', name: 'Pipe Stick', subtitle: 'Batang Pipa', category: CATEGORIES.WEAPON },
  { id: 'weapon_golf_stick', name: 'Golf Stick', subtitle: 'Stik Golf', category: CATEGORIES.WEAPON },
  { id: 'weapon_rope', name: 'Rope', subtitle: 'Tali', category: CATEGORIES.WEAPON },
  { id: 'weapon_poison', name: 'Poison', subtitle: 'Racun', category: CATEGORIES.WEAPON },
  { id: 'weapon_knife', name: 'Knife', subtitle: 'Pisau', category: CATEGORIES.WEAPON },
  { id: 'weapon_throwing_knife', name: 'Throwing Knife', subtitle: 'Pisau Lempar', category: CATEGORIES.WEAPON },
  { id: 'weapon_scissors', name: 'Scissors', subtitle: 'Gunting', category: CATEGORIES.WEAPON },
];

export const CLUE_BY_ID = Object.fromEntries(CLUE_CARDS.map((c) => [c.id, c]));

export const ACTION_GROUPS = {
  INFO: 'info',
  DEFENSE: 'defense',
  SPEED: 'speed',
  DISRUPT: 'disrupt',
};

export const ACTION_CARDS = {
  investigasi: {
    type: 'investigasi',
    name: 'Investigasi',
    count: 8,
    group: ACTION_GROUPS.INFO,
    needsTargetPlayer: true,
    clueSelectCount: 3,
    passive: false,
    visibility: 'Rahasia',
    description: 'Pilih 1 pemain dan 3 petunjuk. Target wajib menunjukkan 1 jika punya, atau menyatakan tidak punya.',
  },
  search: {
    type: 'search',
    name: 'Search',
    count: 4,
    group: ACTION_GROUPS.INFO,
    needsTargetPlayer: false,
    clueSelectCount: 1,
    passive: false,
    visibility: 'Terbuka',
    description: 'Pilih 1 petunjuk. Semua pemain lain wajib mengaku dan menunjukkan jika memegangnya.',
  },
  peek_case: {
    type: 'peek_case',
    name: 'Peek Case',
    count: 2,
    group: ACTION_GROUPS.INFO,
    needsTargetPlayer: false,
    clueSelectCount: 0,
    passive: false,
    visibility: 'Rahasia',
    description: 'Melihat secara rahasia 1 dari 3 Kartu Kasus asli (dipilih acak).',
  },
  deteksi: {
    type: 'deteksi',
    name: 'Deteksi',
    count: 2,
    group: ACTION_GROUPS.INFO,
    needsTargetPlayer: true,
    clueSelectCount: 0,
    passive: false,
    visibility: 'Rahasia',
    description: 'Pilih 1 pemain untuk melihat 1 kartu petunjuk acak miliknya secara rahasia.',
  },
  reveal_clue: {
    type: 'reveal_clue',
    name: 'Reveal Clue',
    count: 2,
    group: ACTION_GROUPS.INFO,
    needsTargetPlayer: true,
    clueSelectCount: 0,
    passive: false,
    visibility: 'Rahasia',
    description: 'Pilih 1 pemain untuk melihat 1 kartu petunjuk acak miliknya secara rahasia.',
  },
  alibi: {
    type: 'alibi',
    name: 'Alibi',
    count: 3,
    group: ACTION_GROUPS.DEFENSE,
    needsTargetPlayer: false,
    clueSelectCount: 0,
    passive: true,
    visibility: 'Terbuka',
    description: 'Simpan di tangan. Gunakan saat di-Investigasi untuk menolak menunjukkan kartu.',
  },
  double_action: {
    type: 'double_action',
    name: 'Double Action',
    count: 3,
    group: ACTION_GROUPS.SPEED,
    needsTargetPlayer: false,
    clueSelectCount: 0,
    passive: false,
    visibility: 'Terbuka',
    description: 'Tidak memakai jatah aksi dan menambah +1 jatah aksi lagi di giliran ini.',
  },
  steal_action: {
    type: 'steal_action',
    name: 'Steal Action',
    count: 3,
    group: ACTION_GROUPS.DISRUPT,
    needsTargetPlayer: true,
    clueSelectCount: 0,
    passive: false,
    visibility: 'Terbuka',
    description: 'Ambil 1 kartu Aksi acak dari tangan pemain target.',
  },
  sabotage: {
    type: 'sabotage',
    name: 'Sabotage',
    count: 2,
    group: ACTION_GROUPS.DISRUPT,
    needsTargetPlayer: true,
    clueSelectCount: 0,
    passive: false,
    visibility: 'Terbuka',
    description: 'Memaksa target membuang 1 kartu Aksi acak miliknya.',
  },
  diversion: {
    type: 'diversion',
    name: 'Diversion',
    count: 3,
    group: ACTION_GROUPS.DISRUPT,
    needsTargetPlayer: true,
    clueSelectCount: 0,
    passive: false,
    visibility: 'Terbuka',
    description: 'Memaksa target membuang 1 kartu Aksi acak miliknya.',
  },
  skip_turn: {
    type: 'skip_turn',
    name: 'Skip Turn',
    count: 2,
    group: ACTION_GROUPS.DISRUPT,
    needsTargetPlayer: true,
    clueSelectCount: 0,
    passive: false,
    visibility: 'Terbuka',
    description: 'Target kehilangan giliran berikutnya.',
  },
  switch_hands: {
    type: 'switch_hands',
    name: 'Switch Hands',
    count: 2,
    group: ACTION_GROUPS.DISRUPT,
    needsTargetPlayer: true,
    clueSelectCount: 0,
    passive: false,
    visibility: 'Terbuka',
    description: 'Menukar seluruh kartu Aksi di tanganmu dengan seluruh kartu Aksi milik target.',
  },
  framed: {
    type: 'framed',
    name: 'Framed',
    count: 3,
    group: ACTION_GROUPS.DISRUPT,
    needsTargetPlayer: true,
    clueSelectCount: 0,
    passive: false,
    visibility: 'Terbuka',
    description: 'Menukar 1 kartu petunjuk acak milikmu dengan 1 kartu petunjuk acak milik target.',
  },
};

export const GAME_CONFIG = {
  MIN_PLAYERS_NO_IMPOSTER: 2,
  MIN_PLAYERS_IMPOSTER: 3,
  MAX_PLAYERS: 6,
  MAX_ACTION_HAND: 5,
  INITIAL_ACTION_CARDS: 3,
  TURN_DURATION_SEC: 60,
  RESPONSE_DURATION_SEC: 45,
};

export const GAME_MODES = {
  SOLO_IMPOSTER: 'solo_imposter',
  TEAM_IMPOSTER: 'team_imposter',
  NO_IMPOSTER: 'no_imposter',
};

export const ROLES = {
  DETECTIVE: 'detective',
  IMPOSTER: 'imposter',
};

export const BOT_LEVELS = {
  EASY: 'easy',
  MEDIUM: 'medium',
  HARD: 'hard',
};

export const PHASES = {
  LOBBY: 'lobby',
  PLAYING: 'playing',
  ENDED: 'ended',
};

export const ASSUMPTION_MARKS = {
  NONE: 'none',
  ELIMINATED: 'eliminated', // Tengkorak merah + dicoret
  CONFIRMED: 'confirmed',   // Centang hijau (V)
  SUSPECT: 'suspect',       // Tanda tanya kuning (?)
};
