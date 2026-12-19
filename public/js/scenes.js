// Alteva — Static World Data (Items, Recipes, Quests, Scenes, NPCs & Audio)
// === DATA_WORLD.JS: 40 ESCENAS (32 EXTERIORES + 8 INTERIORES), 12 NPCS, 2 MASCOTAS, 65 ITEMS, 11 RECETAS, 55 ENCARGOS, 10 ACCIONES SOCIALES ===

const W = 112, H = 64;
const S = 2, CW = W * S, CH = H * S;
const CELL = 48;

const ITEMS = {
  // Ingredientes (atlas_cooking 0..11)
  raw_fish:     { id:'raw_fish',     name:'Pescado crudo',      cat:'ingredient', atlas:'atlas_cooking', idx:0,  price:8,  hunger:8 },
  fish_fillet:  { id:'fish_fillet',  name:'Filete cortado',     cat:'ingredient', atlas:'atlas_cooking', idx:1,  price:12, hunger:12 },
  mushroom:     { id:'mushroom',     name:'Hongo silvestre',    cat:'ingredient', atlas:'atlas_cooking', idx:2,  price:7,  hunger:8 },
  chopped_mush: { id:'chopped_mush', name:'Hongos picados',     cat:'ingredient', atlas:'atlas_cooking', idx:3,  price:10, hunger:10 },
  berries:      { id:'berries',      name:'Bayas rojas',        cat:'ingredient', atlas:'atlas_cooking', idx:4,  price:6,  hunger:10, thirst:6 },
  apple:        { id:'apple',        name:'Manzana roja',       cat:'ingredient', atlas:'atlas_cooking', idx:5,  price:7,  hunger:12, thirst:8 },
  lemon:        { id:'lemon',        name:'Limón',              cat:'ingredient', atlas:'atlas_cooking', idx:6,  price:6,  thirst:10 },
  herbs:        { id:'herbs',        name:'Hierbas frescas',    cat:'ingredient', atlas:'atlas_cooking', idx:7,  price:6,  hunger:4, energy:4 },
  sea_salt:     { id:'sea_salt',     name:'Sal marina',         cat:'ingredient', atlas:'atlas_cooking', idx:8,  price:5 },
  flour:        { id:'flour',        name:'Harina',             cat:'ingredient', atlas:'atlas_cooking', idx:9,  price:6 },
  olive_oil:    { id:'olive_oil',    name:'Aceite de oliva',    cat:'ingredient', atlas:'atlas_cooking', idx:10, price:9 },
  butter_egg:   { id:'butter_egg',   name:'Mantequilla y huevo',cat:'ingredient', atlas:'atlas_cooking', idx:11, price:10 },

  // Platillos y Bebidas (atlas_cooking 12..23)
  grilled_fish: { id:'grilled_fish', name:'Pescado asado',      cat:'food',  atlas:'atlas_cooking', idx:12, price:28, hunger:42, energy:15, anim:'eat' },
  mush_soup:    { id:'mush_soup',    name:'Sopa de hongos',     cat:'food',  atlas:'atlas_cooking', idx:13, price:26, hunger:36, thirst:18, energy:14, anim:'eat' },
  seafood_stew: { id:'seafood_stew', name:'Caldo marinero',     cat:'food',  atlas:'atlas_cooking', idx:14, price:42, hunger:55, thirst:24, energy:22, anim:'eat' },
  berry_tart:   { id:'berry_tart',   name:'Tarta de bayas',     cat:'food',  atlas:'atlas_cooking', idx:15, price:34, hunger:40, energy:24, anim:'eat' },
  rustic_bread: { id:'rustic_bread', name:'Pan rústico',        cat:'food',  atlas:'atlas_cooking', idx:16, price:22, hunger:34, energy:12, anim:'eat' },
  apple_pie:    { id:'apple_pie',    name:'Pay de manzana',     cat:'food',  atlas:'atlas_cooking', idx:17, price:38, hunger:46, energy:26, anim:'eat' },
  sierra_coffee:{ id:'sierra_coffee',name:'Café de sierra',     cat:'drink', atlas:'atlas_cooking', idx:18, price:24, thirst:34, energy:36, anim:'drink' },
  herb_tea:     { id:'herb_tea',     name:'Té de hierbas',      cat:'drink', atlas:'atlas_cooking', idx:19, price:20, thirst:40, energy:20, anim:'drink' },
  warm_cider:   { id:'warm_cider',   name:'Sidra caliente',     cat:'drink', atlas:'atlas_cooking', idx:20, price:26, thirst:38, hunger:12, energy:18, anim:'drink' },
  lemonade:     { id:'lemonade',     name:'Limonada fresca',    cat:'drink', atlas:'atlas_cooking', idx:21, price:18, thirst:48, energy:12, anim:'drink' },
  hot_cocoa:    { id:'hot_cocoa',    name:'Chocolate caliente', cat:'drink', atlas:'atlas_cooking', idx:22, price:28, thirst:36, hunger:16, energy:28, anim:'drink' },
  burnt_dish:   { id:'burnt_dish',   name:'Plato quemado',      cat:'food',  atlas:'atlas_cooking', idx:23, price:2,  hunger:8,  energy:-4, anim:'eat' },

  // Pesca, Bichos y Minerales (atlas_nature 0..23)
  sardine:      { id:'sardine',      name:'Sardina',            cat:'fish',  atlas:'atlas_nature', idx:0,  price:9,  fishForCook:true },
  seabass:      { id:'seabass',      name:'Lubina',             cat:'fish',  atlas:'atlas_nature', idx:1,  price:18, fishForCook:true },
  trout:        { id:'trout',        name:'Trucha de río',      cat:'fish',  atlas:'atlas_nature', idx:2,  price:20, fishForCook:true },
  moonfish:     { id:'moonfish',     name:'Pez luna',           cat:'fish',  atlas:'atlas_nature', idx:3,  price:35, fishForCook:true },
  gold_carp:    { id:'gold_carp',    name:'Carpa dorada',       cat:'fish',  atlas:'atlas_nature', idx:4,  price:45, fishForCook:true },
  king_faro:    { id:'king_faro',    name:'Rey del Faro',       cat:'fish',  atlas:'atlas_nature', idx:5,  price:95, fishForCook:true, museum:true },
  crab:         { id:'crab',         name:'Cangrejo',           cat:'fish',  atlas:'atlas_nature', idx:6,  price:16, seafood:true },
  squid:        { id:'squid',        name:'Calamar',            cat:'fish',  atlas:'atlas_nature', idx:7,  price:22, seafood:true },
  old_boot:     { id:'old_boot',     name:'Bota vieja',         cat:'material', atlas:'atlas_nature', idx:8, price:2 },
  bottle_note:  { id:'bottle_note',  name:'Botella con nota',   cat:'special',  atlas:'atlas_nature', idx:9, price:30, museum:true },
  blue_bfly:    { id:'blue_bfly',    name:'Mariposa azul',      cat:'bug',   atlas:'atlas_nature', idx:10, price:15, museum:true },
  monarch_bfly: { id:'monarch_bfly', name:'Mariposa monarca',   cat:'bug',   atlas:'atlas_nature', idx:11, price:22, museum:true },
  beetle:       { id:'beetle',       name:'Escarabajo',         cat:'bug',   atlas:'atlas_nature', idx:12, price:14, museum:true },
  firefly:      { id:'firefly',      name:'Luciérnaga',         cat:'bug',   atlas:'atlas_nature', idx:13, price:18 },
  dragonfly:    { id:'dragonfly',    name:'Libélula',           cat:'bug',   atlas:'atlas_nature', idx:14, price:20, museum:true },
  firefly_jar:  { id:'firefly_jar',  name:'Frasco luciérnagas', cat:'special', atlas:'atlas_nature', idx:15, price:38 },
  stone:        { id:'stone',        name:'Piedra',             cat:'material', atlas:'atlas_nature', idx:16, price:5 },
  copper_ore:   { id:'copper_ore',   name:'Mena de cobre',      cat:'material', atlas:'atlas_nature', idx:17, price:16 },
  iron_ore:     { id:'iron_ore',     name:'Mena de hierro',     cat:'material', atlas:'atlas_nature', idx:18, price:24 },
  quartz:       { id:'quartz',       name:'Cristal de cuarzo',  cat:'material', atlas:'atlas_nature', idx:19, price:36, museum:true },
  crystal_salt: { id:'crystal_salt', name:'Sal cristalina',     cat:'material', atlas:'atlas_nature', idx:20, price:18 },
  ammonite:     { id:'ammonite',     name:'Fósil amonita',      cat:'special',  atlas:'atlas_nature', idx:21, price:60, museum:true },
  firewood:     { id:'firewood',     name:'Leña seca',          cat:'material', atlas:'atlas_nature', idx:22, price:8 },
  pine_resin:   { id:'pine_resin',   name:'Resina de pino',     cat:'material', atlas:'atlas_nature', idx:23, price:14 },

  // Herramientas, Cosméticos, Muebles y Cartas (atlas_gear 0..17)
  bamboo_rod:   { id:'bamboo_rod',   name:'Caña de bambú',      cat:'tool', atlas:'atlas_gear', idx:0,  price:25, ownedStart:true },
  pro_rod:      { id:'pro_rod',      name:'Caña reforzada',     cat:'tool', atlas:'atlas_gear', idx:1,  price:90 },
  bug_net:      { id:'bug_net',      name:'Red de insectos',    cat:'tool', atlas:'atlas_gear', idx:2,  price:30, ownedStart:true },
  pickaxe:      { id:'pickaxe',      name:'Pico minero',        cat:'tool', atlas:'atlas_gear', idx:3,  price:35, ownedStart:true },
  axe:          { id:'axe',          name:'Hacha de leñador',   cat:'tool', atlas:'atlas_gear', idx:4,  price:45 },
  shovel:       { id:'shovel',       name:'Pala de campo',      cat:'tool', atlas:'atlas_gear', idx:5,  price:40 },
  watering_can: { id:'watering_can', name:'Regadera',           cat:'tool', atlas:'atlas_gear', idx:6,  price:35 },
  brass_lantern:{ id:'brass_lantern',name:'Linterna de latón',  cat:'tool', atlas:'atlas_gear', idx:7,  price:65 },
  iron_skillet: { id:'iron_skillet', name:'Sartén de hierro',   cat:'tool', atlas:'atlas_gear', idx:8,  price:75 },
  guitar:       { id:'guitar',       name:'Guitarra acústica',  cat:'tool', atlas:'atlas_gear', idx:9,  price:80 },
  harmonica:    { id:'harmonica',    name:'Armónica',           cat:'tool', atlas:'atlas_gear', idx:10, price:50 },
  field_journal:{ id:'field_journal',name:'Diario de campo',    cat:'tool', atlas:'atlas_gear', idx:11, price:20, ownedStart:true },
  straw_hat:    { id:'straw_hat',    name:'Sombrero de paja',   cat:'cosmetic', atlas:'atlas_gear', idx:12, price:55 },
  wool_cloak:   { id:'wool_cloak',   name:'Capa de lana',       cat:'cosmetic', atlas:'atlas_gear', idx:13, price:70 },
  travel_pack:  { id:'travel_pack',  name:'Mochila viajera',    cat:'cosmetic', atlas:'atlas_gear', idx:14, price:85 },
  cabin_bed:    { id:'cabin_bed',    name:'Cama de cabaña',     cat:'furniture', atlas:'atlas_gear', idx:15, price:110 },
  oak_chest:    { id:'oak_chest',    name:'Baúl de roble',      cat:'furniture', atlas:'atlas_gear', idx:16, price:90 },
  fish_trophy:  { id:'fish_trophy',  name:'Trofeo de pesca',    cat:'furniture', atlas:'atlas_gear', idx:17, price:120 },

  // Objetos de entrega para encargos
  letter_marta:  { id:'letter_marta',  name:'Carta para Marta',     cat:'quest', atlas:'atlas_gear', idx:11, price:0 },
  parcel_braulio:{ id:'parcel_braulio',name:'Paquete de Braulio',   cat:'quest', atlas:'atlas_gear', idx:14, price:0 },
  wire_mateo:    { id:'wire_mateo',    name:'Telegrama del Faro',   cat:'quest', atlas:'atlas_gear', idx:11, price:0 },
  mail_nora:     { id:'mail_nora',     name:'Correo a la Cumbre',   cat:'quest', atlas:'atlas_gear', idx:11, price:0 },
  parcel_tomas:  { id:'parcel_tomas',  name:'Encargo para Tomás',   cat:'quest', atlas:'atlas_gear', idx:16, price:0 },
  basket_elena:  { id:'basket_elena',  name:'Cesta de Manzanas',    cat:'quest', atlas:'atlas_cooking', idx:5, price:0 },
  remedy_braulio:{ id:'remedy_braulio',name:'Tónico de Doña Rosa',  cat:'quest', atlas:'atlas_cooking', idx:19, price:0 },
  chart_nicolas: { id:'chart_nicolas', name:'Carta Náutica',        cat:'quest', atlas:'atlas_gear', idx:11, price:0 },
  sheet_music:   { id:'sheet_music',   name:'Partitura de Sofía',   cat:'quest', atlas:'atlas_gear', idx:9, price:0 },
  clock_gear:    { id:'clock_gear',    name:'Piñón de Bronce',      cat:'quest', atlas:'atlas_gear', idx:7, price:0 },
};

const RECIPES = [
  { id:'grilled_fish', name:'Pescado asado',      out:'grilled_fish', req:[{id:'raw_fish',qty:1,anyFish:true},{id:'sea_salt',qty:1},{id:'olive_oil',qty:1}], prepIcon:1, heat:'saltear', desc:'Filetea el pescado fresco, sella con aceite de oliva y da el toque de sal marina.' },
  { id:'mush_soup',    name:'Sopa de hongos',     out:'mush_soup',    req:[{id:'mushroom',qty:2},{id:'herbs',qty:1},{id:'sea_salt',qty:1}], prepIcon:3, heat:'hervir', desc:'Pica hongos del bosque, machaca hierbas en mortero y hierve a fuego medio.' },
  { id:'seafood_stew', name:'Caldo marinero',     out:'seafood_stew', req:[{id:'raw_fish',qty:1,anyFish:true},{id:'crab',qty:1,anySeafood:true},{id:'herbs',qty:1},{id:'sea_salt',qty:1}], prepIcon:1, heat:'hervir', desc:'El clásico caldo del puerto de Braulio con pescado, marisco y hierbas.' },
  { id:'berry_tart',   name:'Tarta de bayas',     out:'berry_tart',   req:[{id:'berries',qty:2},{id:'flour',qty:1},{id:'butter_egg',qty:1}], prepIcon:4, heat:'saltear', desc:'Masa dorada con mantequilla y relleno dulce de bayas silvestres.' },
  { id:'rustic_bread', name:'Pan rústico',        out:'rustic_bread', req:[{id:'flour',qty:2},{id:'sea_salt',qty:1},{id:'olive_oil',qty:1}], prepIcon:9, heat:'saltear', desc:'Amasado a mano con aceite del olivar y corteza crujiente.' },
  { id:'apple_pie',    name:'Pay de manzana',     out:'apple_pie',    req:[{id:'apple',qty:2},{id:'flour',qty:1},{id:'butter_egg',qty:1}], prepIcon:5, heat:'saltear', desc:'Manzanas rojas de la huerta de Lucía horneadas con mantequilla.' },
  { id:'sierra_coffee',name:'Café de sierra',     out:'sierra_coffee',req:[{id:'berries',qty:1},{id:'herbs',qty:1},{id:'butter_egg',qty:1}], prepIcon:18, heat:'hervir', desc:'Infusión tostada y cremosa que levanta el ánimo y restaura mucha energía.' },
  { id:'herb_tea',     name:'Té de hierbas',      out:'herb_tea',     req:[{id:'herbs',qty:2},{id:'lemon',qty:1}], prepIcon:7, heat:'hervir', desc:'Receta calmante de Doña Rosa con hierbas frescas y gotas de limón.' },
  { id:'warm_cider',   name:'Sidra caliente',     out:'warm_cider',   req:[{id:'apple',qty:2},{id:'herbs',qty:1}], prepIcon:5, heat:'hervir', desc:'Manzana machacada al mortero y cocida a fuego lento con hierbas aromáticas.' },
  { id:'lemonade',     name:'Limonada fresca',    out:'lemonade',     req:[{id:'lemon',qty:2},{id:'herbs',qty:1}], prepIcon:6, heat:'hervir', desc:'Refrescante y ligera; quita casi toda la sed en un instante.' },
  { id:'hot_cocoa',    name:'Chocolate caliente', out:'hot_cocoa',    req:[{id:'butter_egg',qty:1},{id:'berries',qty:1},{id:'flour',qty:1}], prepIcon:22, heat:'hervir', desc:'Bebida espesa y reconfortante perfecta para las noches junto al faro.' },
];

const SOCIAL_ACTIONS = [
  { id:'hug',      name:'Abrazo',         atlas:'atlas_gear',  idx:18, mf:'mf_hug_fist',       row:0, dur:2.0, particle:'heart', msg:'se dieron un cálido abrazo' },
  { id:'fist',     name:'Puñito',         atlas:'atlas_gear',  idx:19, mf:'mf_hug_fist',       row:1, dur:1.6, particle:'spark', msg:'chocaron los puñitos' },
  { id:'shake',    name:'Apretón',        atlas:'atlas_gear',  idx:20, mf:'mf_shake_toast',    row:0, dur:1.8, particle:'spark', msg:'estrecharon la mano' },
  { id:'toast',    name:'Brindar',        atlas:'atlas_gear',  idx:21, mf:'mf_shake_toast',    row:1, dur:2.0, particle:'gold',  msg:'brindaron juntos' },
  { id:'highfive', name:'Choca cinco',    atlas:'atlas_props', idx:18, mf:'mf_highfive_dance', row:0, dur:1.6, particle:'spark', msg:'chocaron esos cinco' },
  { id:'dance',    name:'Bailar',         atlas:'atlas_props', idx:20, mf:'mf_highfive_dance', row:1, dur:2.6, particle:'note',  msg:'bailaron con ritmo' },
  { id:'share',    name:'Compartir',      atlas:'atlas_gear',  idx:22, pose:'social', col:2, row:0, dur:1.8, particle:'heart', msg:'compartieron provisiones' },
  { id:'rps',      name:'Piedra-Papel',   atlas:'atlas_props', idx:19, pose:'social', col:0, row:0, dur:2.0, particle:'spark', msg:'jugaron Piedra, Papel o Tijera' },
  { id:'music',    name:'Tocar música',   atlas:'atlas_gear',  idx:9,  pose:'social', col:1, row:1, dur:2.5, particle:'note',  msg:'improvisaron una melodía' },
  { id:'photo',    name:'Foto juntos',    atlas:'atlas_props', idx:21, pose:'social', col:3, row:0, dur:1.8, particle:'flash', msg:'se tomaron una foto recuerdo' },
];

const NPCS = {
  npc_marta: {
    id:'npc_marta', name:'Marta', role:'Posadera y Cocinera', scene:'interior_tavern', x:48, facing:1,
    greeting:'¡Bienvenido a la Taberna del Faro! Siéntete en casa: usa mi cocina cuando gustes o descansa arriba por 15 monedas.',
    shop:['mush_soup','rustic_bread','sierra_coffee','warm_cider','hot_cocoa','sea_salt','flour','olive_oil','butter_egg'],
    innPrice:15
  },
  npc_elena: {
    id:'npc_elena', name:'Elena', role:'Tendera', scene:'interior_shop', x:84, facing:-1,
    greeting:'¡Hola viajero! Aquí tienes ingredientes frescos, herramientas del valle y buen precio por lo que recolectes.',
    shop:['sea_salt','flour','olive_oil','butter_egg','lemon','apple','berries','pro_rod','axe','shovel','watering_can','iron_skillet','straw_hat','wool_cloak','travel_pack','cabin_bed','oak_chest']
  },
  npc_braulio: {
    id:'npc_braulio', name:'Braulio', role:'Pescador Veterano', scene:'interior_fishmarket', x:74, facing:-1,
    greeting:'La marea trae buena pesca hoy. Si atrapas un pez raro en la bahía o en la laguna, tráelo a la lonja.',
    shop:['raw_fish','sardine','crab','squid','sea_salt','pro_rod','fish_trophy']
  },
  npc_tomas: {
    id:'npc_tomas', name:'Tomás', role:'Carpintero y Herrero', scene:'interior_workshop', x:75, facing:-1,
    greeting:'Un buen viajero cuida sus herramientas. Tráeme madera, cobre o hierro y mantendremos el valle en pie.',
    shop:['pickaxe','axe','shovel','brass_lantern','iron_skillet','oak_chest','cabin_bed']
  },
  npc_nicolas: {
    id:'npc_nicolas', name:'Nicolás', role:'Archivero del Museo', scene:'interior_museum', x:56, facing:1,
    greeting:'Cada fósil, insecto raro o reliquia cuenta la historia del valle. Puedes donar piezas únicas al archivo.',
    isMuseum:true
  },
  npc_mateo: {
    id:'npc_mateo', name:'Don Mateo', role:'Farero', scene:'interior_lighthouse', x:76, facing:-1,
    greeting:'Desde esta torre se ve toda la bahía. Mantener la lente limpia y la lámpara encendida es un oficio paciente.'
  },
  npc_rosa: {
    id:'npc_rosa', name:'Doña Rosa', role:'Herbolaria', scene:'interior_herbalist', x:58, facing:1,
    greeting:'El bosque profundo guarda remedios para el cansancio y el alma. Puedes usar mi fogón para tus infusiones.',
    shop:['herbs','mushroom','berries','lemon','herb_tea','firefly_jar','watering_can']
  },
  npc_lucia: {
    id:'npc_lucia', name:'Lucía', role:'Agricultora', scene:'orchard_hill', x:54, facing:-1,
    greeting:'¡Las manzanas de esta temporada salieron dulcísimas! Qué buena vista se tiene desde la ladera.',
    shop:['apple','berries','lemon','flour','warm_cider']
  },
  npc_felix: {
    id:'npc_felix', name:'Félix', role:'Minero y Geólogo', scene:'stone_pass', x:48, facing:1,
    greeting:'Estas rocas guardan vetas de cobre, sal cristalina y cuarzo puro. Usa bien el pico en los afloramientos.'
  },
  npc_sofia: {
    id:'npc_sofia', name:'Sofía', role:'Músico Ambulante', scene:'market', x:66, facing:-1,
    greeting:'La fuente lleva el compás del pueblo. Si te animas, pulsa R cerca de mí o consigue una guitarra.',
    shop:['guitar','harmonica','lemonade']
  },
  npc_elias: {
    id:'npc_elias', name:'Elías', role:'Cartero del Valle', scene:'west_gate', x:48, facing:1,
    greeting:'Recorro el valle de punta a punta, pero hoy llevo la saca llena. ¿Me echas una mano con unas entregas?'
  },
  npc_nora: {
    id:'npc_nora', name:'Nora', role:'Astrónoma', scene:'cloud_terrace', x:44, facing:1,
    greeting:'Aquí arriba el cielo es cristalino. Cuando cae la noche se ven constelaciones que nadie distingue en el puerto.'
  }
};

const PETS = [
  { id:'pet_cat', name:'Mishi (Gato del Muelle)', scene:'harbor_pier', x:70, msg:'Mishi ronronea suavemente y se frota contra tus botas. (+5 Energía)' },
  { id:'pet_dog', name:'Toby (Perro de la Plaza)', scene:'town', x:62, msg:'Toby mueve la cola entusiasmado y da un saltito feliz. (+5 Energía)' }
];

// === 55 ENCARGOS INTERCONECTADOS (12 NPCS) ===
// Tipos de objetivo: 'have' (tener ítems), 'deliver' (entregar ítem especial al NPC destino), 'cook' (cocinar receta), 'social' (hacer acción R), 'visit' (visitar escena), 'relics' (reliquias)
const QUESTS = [
  // --- MARTA (5) ---
  { id:'q01', npc:'npc_marta', title:'Hongos para la olla', cat:'Recolección', desc:'Recolecta 2 hongos silvestres en el bosque y tráeselos a Marta en la Taberna.', type:'have', item:'mushroom', qty:2, rewardGold:35, rewardItem:'sea_salt', rewardQty:2 },
  { id:'q02', npc:'npc_marta', title:'Sopa de hongos casera', cat:'Cocina', desc:'Prepara 1 Sopa de hongos paso a paso en cualquier estación de cocina y llévasela a Marta.', type:'have', item:'mush_soup', qty:1, rewardGold:55, rewardItem:'olive_oil', rewardQty:2 },
  { id:'q03', npc:'npc_marta', title:'Caldo marinero del día', cat:'Cocina', desc:'Cocina 1 Caldo marinero (pescado, cangrejo/calamar, hierbas y sal) para la cena de la posada.', type:'have', item:'seafood_stew', qty:1, rewardGold:80, rewardItem:'butter_egg', rewardQty:2 },
  { id:'q04', npc:'npc_marta', title:'Pan tibio para el farero', cat:'Cocina', desc:'Hornea 1 Pan rústico y entrégaselo a Don Mateo en el Mirador del Faro.', type:'have', item:'rustic_bread', qty:1, turnInNpc:'npc_mateo', rewardGold:65 },
  { id:'q05', npc:'npc_marta', title:'Banquete de la Posada', cat:'Cocina', desc:'Lleva 1 Pescado asado y 1 Tarta de bayas a Marta para celebrar la noche del valle.', type:'multi', reqs:[{item:'grilled_fish',qty:1},{item:'berry_tart',qty:1}], rewardGold:130, rewardItem:'iron_skillet', rewardQty:1 },

  // --- ELENA (5) ---
  { id:'q06', npc:'npc_elena', title:'Bayas recién cortadas', cat:'Recolección', desc:'Recoge 3 bayas rojas en el bosque o huertos para el escaparate de Elena.', type:'have', item:'berries', qty:3, rewardGold:35, rewardItem:'flour', rewardQty:2 },
  { id:'q07', npc:'npc_elena', title:'Sal de la bahía', cat:'Recolección', desc:'Consigue 2 unidades de Sal cristalina en las rocas costeras o la sierra para Elena.', type:'have', item:'crystal_salt', qty:2, rewardGold:55 },
  { id:'q08', npc:'npc_elena', title:'Paquete para el taller', cat:'Entrega', desc:'Lleva este encargo sellado de Elena a Tomás en el Taller de la Avenida del Reloj.', type:'deliver', giveItem:'parcel_tomas', turnInNpc:'npc_tomas', rewardGold:45 },
  { id:'q09', npc:'npc_elena', title:'Tarta de encargo', cat:'Cocina', desc:'Cocina 1 Tarta de bayas paso a paso y entrégala en la Tienda General de Elena.', type:'have', item:'berry_tart', qty:1, rewardGold:75 },
  { id:'q10', npc:'npc_elena', title:'Surtido del valle', cat:'Recolección', desc:'Lleva 2 manzanas rojas y 2 limones frescos a Elena.', type:'multi', reqs:[{item:'apple',qty:2},{item:'lemon',qty:2}], rewardGold:70, rewardItem:'straw_hat', rewardQty:1 },

  // --- BRAULIO (5) ---
  { id:'q11', npc:'npc_braulio', title:'Primera pesca del muelle', cat:'Pesca', desc:'Pesca 2 sardinas en el Muelle de Pescadores o la Costa y muéstraselas a Braulio.', type:'have', item:'sardine', qty:2, rewardGold:40 },
  { id:'q12', npc:'npc_braulio', title:'Lubina de la cala', cat:'Pesca', desc:'Pesca 1 Lubina en la bahía o la Cala de los Acantilados para la lonja.', type:'have', item:'seabass', qty:1, rewardGold:55 },
  { id:'q13', npc:'npc_braulio', title:'Trucha de altura', cat:'Pesca', desc:'Sube a la Laguna de la Sierra y pesca 1 Trucha de río para Braulio.', type:'have', item:'trout', qty:1, rewardGold:70 },
  { id:'q14', npc:'npc_braulio', title:'Cangrejos de la marea', cat:'Pesca', desc:'Captura 2 cangrejos en el muelle o la cala y llévalos a la lonja.', type:'have', item:'crab', qty:2, rewardGold:65 },
  { id:'q15', npc:'npc_braulio', title:'Leyenda del Rey del Faro', cat:'Pesca', desc:'Atrapa 1 pez legendario (Rey del Faro o Carpa dorada) y preséntalo ante Braulio.', type:'any', items:['king_faro','gold_carp'], qty:1, rewardGold:160, rewardItem:'fish_trophy', rewardQty:1 },

  // --- TOMÁS (5) ---
  { id:'q16', npc:'npc_tomas', title:'Leña seca para la fragua', cat:'Recolección', desc:'Reúne 3 trozos de leña seca en el bosque y entrégaselos a Tomás en su Taller.', type:'have', item:'firewood', qty:3, rewardGold:45 },
  { id:'q17', npc:'npc_tomas', title:'Cobre del desfiladero', cat:'Minería', desc:'Extrae 2 menas de cobre en el Paso de la Piedra o Mirador de la Cumbre para Tomás.', type:'have', item:'copper_ore', qty:2, rewardGold:65 },
  { id:'q18', npc:'npc_tomas', title:'Hierro de la sierra', cat:'Minería', desc:'Pica 2 menas de hierro en la sierra o ruinas para forjar piezas nuevas.', type:'have', item:'iron_ore', qty:2, rewardGold:85 },
  { id:'q19', npc:'npc_tomas', title:'Resina de pino', cat:'Recolección', desc:'Consigue 2 de resina de pino en el Bosque Profundo para sellar las vigas.', type:'have', item:'pine_resin', qty:2, rewardGold:60 },
  { id:'q20', npc:'npc_tomas', title:'Piñón para el Faro', cat:'Entrega', desc:'Lleva el piñón de bronce recién forjado por Tomás hasta Don Mateo en el Faro.', type:'deliver', giveItem:'clock_gear', turnInNpc:'npc_mateo', rewardGold:90, rewardItem:'brass_lantern', rewardQty:1 },

  // --- NICOLÁS (5) ---
  { id:'q21', npc:'npc_nicolas', title:'Fósil del acantilado', cat:'Minería', desc:'Excava o pica hasta encontrar 1 Fósil amonita y llévaselo a Nicolás en el Museo.', type:'have', item:'ammonite', qty:1, rewardGold:110 },
  { id:'q22', npc:'npc_nicolas', title:'Alas azul cobalto', cat:'Insectos', desc:'Atrapa 1 Mariposa azul con tu red en el parque o el bosque para la vitrina.', type:'have', item:'blue_bfly', qty:1, rewardGold:45 },
  { id:'q23', npc:'npc_nicolas', title:'Mensaje en la marea', cat:'Pesca', desc:'Pesca 1 Botella con nota en la costa o el islote y entrégala al archivo del Museo.', type:'have', item:'bottle_note', qty:1, rewardGold:85 },
  { id:'q24', npc:'npc_nicolas', title:'Cuarzo de archivo', cat:'Minería', desc:'Trae 1 Cristal de cuarzo de la sierra para catalogarlo en el Museo.', type:'have', item:'quartz', qty:1, rewardGold:80 },
  { id:'q25', npc:'npc_nicolas', title:'Guardián de Recuerdos', cat:'Exploración', desc:'Reúne al menos 6 Reliquias doradas repartidas por el valle y reporta a Nicolás.', type:'relics', qty:6, rewardGold:150, rewardItem:'wool_cloak', rewardQty:1 },

  // --- DON MATEO (5) ---
  { id:'q26', npc:'npc_mateo', title:'Aceite para la lámpara', cat:'Entrega', desc:'Lleva 2 frascos de Aceite de oliva al Mirador del Faro para mantener la llama.', type:'have', item:'olive_oil', qty:2, rewardGold:45 },
  { id:'q27', npc:'npc_mateo', title:'Chocolate de guardia', cat:'Cocina', desc:'Prepara 1 Chocolate caliente paso a paso y súbelo al Mirador del Faro.', type:'have', item:'hot_cocoa', qty:1, rewardGold:75 },
  { id:'q28', npc:'npc_mateo', title:'Carta náutica al Museo', cat:'Entrega', desc:'Entrega la vieja Carta Náutica de Don Mateo a Nicolás en el Museo del Mercado.', type:'deliver', giveItem:'chart_nicolas', turnInNpc:'npc_nicolas', rewardGold:60 },
  { id:'q29', npc:'npc_mateo', title:'Pescado asado del vigía', cat:'Cocina', desc:'Cocina 1 Pescado asado y llévaselo a Don Mateo en el Faro.', type:'have', item:'grilled_fish', qty:1, rewardGold:70 },
  { id:'q30', npc:'npc_mateo', title:'Hasta el Torreón del Este', cat:'Exploración', desc:'Cruza la Calzada de la Marea hasta el Torreón del Islote y regresa con Don Mateo.', type:'visit', scene:'islet_tower', rewardGold:85 },

  // --- DOÑA ROSA (5) ---
  { id:'q31', npc:'npc_rosa', title:'Hierbas del claro', cat:'Recolección', desc:'Recolecta 3 manojos de hierbas frescas en el bosque para Doña Rosa.', type:'have', item:'herbs', qty:3, rewardGold:40 },
  { id:'q32', npc:'npc_rosa', title:'Luz de luciérnagas', cat:'Insectos', desc:'Atrapa 2 luciérnagas en el Bosque Profundo y entrégaselas a Doña Rosa.', type:'have', item:'firefly', qty:2, rewardGold:65, rewardItem:'firefly_jar', rewardQty:1 },
  { id:'q33', npc:'npc_rosa', title:'Infusión paso a paso', cat:'Cocina', desc:'Prepara 1 Té de hierbas en la estación de cocina para Doña Rosa.', type:'have', item:'herb_tea', qty:1, rewardGold:60 },
  { id:'q34', npc:'npc_rosa', title:'Tónico para Braulio', cat:'Entrega', desc:'Lleva el Tónico herbal de Doña Rosa hasta Braulio en la Lonja del Puente.', type:'deliver', giveItem:'remedy_braulio', turnInNpc:'npc_braulio', rewardGold:75 },
  { id:'q35', npc:'npc_rosa', title:'Libélula de la cascada', cat:'Insectos', desc:'Atrapa 1 Libélula cerca de la Cascada Oculta o el río y llévala a Doña Rosa.', type:'have', item:'dragonfly', qty:1, rewardGold:70 },

  // --- LUCÍA (5) ---
  { id:'q36', npc:'npc_lucia', title:'Cosecha de manzanas', cat:'Recolección', desc:'Recoge 3 manzanas rojas en la Ladera de los Manzanos para Lucía.', type:'have', item:'apple', qty:3, rewardGold:40 },
  { id:'q37', npc:'npc_lucia', title:'Escarabajos del huerto', cat:'Insectos', desc:'Atrapa 2 escarabajos en la huerta o el bosque para proteger los manzanos.', type:'have', item:'beetle', qty:2, rewardGold:55 },
  { id:'q38', npc:'npc_lucia', title:'Sidra de la sierra', cat:'Cocina', desc:'Cocina 1 Sidra caliente paso a paso y compártela con Lucía.', type:'have', item:'warm_cider', qty:1, rewardGold:70 },
  { id:'q39', npc:'npc_lucia', title:'Cesta para la tienda', cat:'Entrega', desc:'Lleva la cesta de manzanas de Lucía hasta Elena en la Tienda General.', type:'deliver', giveItem:'basket_elena', turnInNpc:'npc_elena', rewardGold:60 },
  { id:'q40', npc:'npc_lucia', title:'Pay de manzana dorado', cat:'Cocina', desc:'Prepara 1 Pay de manzana paso a paso y tráelo a la Ladera de los Manzanos.', type:'have', item:'apple_pie', qty:1, rewardGold:95 },

  // --- FÉLIX (4) ---
  { id:'q41', npc:'npc_felix', title:'Muestras de piedra', cat:'Minería', desc:'Pica 3 piedras en el Paso de la Piedra para el estudio geológico de Félix.', type:'have', item:'stone', qty:3, rewardGold:35 },
  { id:'q42', npc:'npc_felix', title:'Veta de cobre alta', cat:'Minería', desc:'Consigue 2 menas de cobre en la sierra y muéstraselas a Félix.', type:'have', item:'copper_ore', qty:2, rewardGold:65 },
  { id:'q43', npc:'npc_felix', title:'Almuerzo de minero', cat:'Cocina', desc:'Lleva 1 Sopa de hongos caliente a Félix en el Paso de la Piedra.', type:'have', item:'mush_soup', qty:1, rewardGold:75 },
  { id:'q44', npc:'npc_felix', title:'Cristal de la laguna', cat:'Minería', desc:'Consigue 1 Cristal de cuarzo y tráelo al Paso de la Piedra.', type:'have', item:'quartz', qty:1, rewardGold:85 },

  // --- SOFÍA (4) ---
  { id:'q45', npc:'npc_sofia', title:'Limonada para la voz', cat:'Cocina', desc:'Prepara 1 Limonada fresca paso a paso y llévasela a Sofía en el Mercado de la Fuente.', type:'have', item:'lemonade', qty:1, rewardGold:55 },
  { id:'q46', npc:'npc_sofia', title:'Monarca de inspiración', cat:'Insectos', desc:'Atrapa 1 Mariposa monarca y muéstrasela a Sofía.', type:'have', item:'monarch_bfly', qty:1, rewardGold:65 },
  { id:'q47', npc:'npc_sofia', title:'Partitura a las nubes', cat:'Entrega', desc:'Lleva la nueva partitura de Sofía a Nora en la Terraza de las Nubes.', type:'deliver', giveItem:'sheet_music', turnInNpc:'npc_nora', rewardGold:95, rewardItem:'harmonica', rewardQty:1 },
  { id:'q48', npc:'npc_sofia', title:'Ritmo compartido', cat:'Social', desc:'Usa la ruleta social (R) para Bailar o Tocar música con alguien y cuéntaselo a Sofía.', type:'social', actions:['dance','music'], rewardGold:65 },

  // --- ELÍAS (4) ---
  { id:'q49', npc:'npc_elias', title:'Correo a la Taberna', cat:'Entrega', desc:'Entrega la carta certificada de Elías a Marta en la Taberna del Pueblo.', type:'deliver', giveItem:'letter_marta', turnInNpc:'npc_marta', rewardGold:45 },
  { id:'q50', npc:'npc_elias', title:'Paquete del puerto', cat:'Entrega', desc:'Lleva el paquete de Elías hasta Braulio en la Lonja del Puente.', type:'deliver', giveItem:'parcel_braulio', turnInNpc:'npc_braulio', rewardGold:60 },
  { id:'q51', npc:'npc_elias', title:'Telegrama al Faro', cat:'Entrega', desc:'Entrega el telegrama urgente a Don Mateo en el Mirador del Faro.', type:'deliver', giveItem:'wire_mateo', turnInNpc:'npc_mateo', rewardGold:70 },
  { id:'q52', npc:'npc_elias', title:'Envío a la Terraza', cat:'Entrega', desc:'Lleva el sobre astronómico de Elías hasta Nora en la Terraza de las Nubes.', type:'deliver', giveItem:'mail_nora', turnInNpc:'npc_nora', rewardGold:95 },

  // --- NORA (3) ---
  { id:'q53', npc:'npc_nora', title:'Café bajo las estrellas', cat:'Cocina', desc:'Prepara 1 Café de sierra paso a paso y súbelo a Nora en la Terraza de las Nubes.', type:'have', item:'sierra_coffee', qty:1, rewardGold:80 },
  { id:'q54', npc:'npc_nora', title:'Luz de calibración', cat:'Entrega', desc:'Lleva 1 Frasco de luciérnagas a Nora para calibrar el telescopio nocturno.', type:'have', item:'firefly_jar', qty:1, rewardGold:90 },
  { id:'q55', npc:'npc_nora', title:'Amistad del valle', cat:'Social', desc:'Realiza 3 interacciones sociales con la ruleta R (Abrazo, Puñito, Brindar, etc.) y reporta a Nora.', type:'socialCount', qty:3, rewardGold:140, rewardItem:'travel_pack', rewardQty:1 },
];

// === 40 ESCENAS: 32 EXTERIORES + 8 INTERIORES CAMINABLES (AUDITADAS PÍXEL A PÍXEL) ===
function getSceneGroundY(sc, x) {
  if (typeof sc.groundFn === 'function') return sc.groundFn(x);
  return sc.groundY;
}

const SCENES = {
  // === RUTA PRINCIPAL (20 ZONAS DE OESTE A ESTE) ===
  dojo_martial_ext: {
    id:'dojo_martial_ext', name:'Fachada del Dojo de Artes Marciales', biome:'town', groundY:59, left:null, right:'west_gate', ambient:'motes',
    doors:[ { x:56, target:'dojo_martial', spawnX:14, label:'Entrar: Dojo de Artes Marciales' } ],
    nodes:[ { kind:'bench', x:96, label:'Sentarse en la Banca' } ],
    spots:[
      { x:56, label:'Dojo Marcial', title:'Sede del Gremio Marcial', text:'Sede principal de los luchadores a puño limpio. Adentro te esperan el tatami continuo, los makiwaras y los sacos pesados.' },
      { x:15, label:'Makiwara', title:'Poste Makiwara', text:'Poste de madera envuelto en cuerda para endurecer los nudillos antes de entrar al combate.' }
    ]
  },
  west_gate: {
    id:'west_gate', name:'Portal del Poniente', biome:'countryside', groundY:59, left:'dojo_martial_ext', right:'olive_chapel', ambient:'motes',
    doors:[
      { x:30, target:'west_valley_road', spawnX:80, label:'Cruzar el Arco: Calzada de los Cipreses ↑' }
    ],
    nodes:[ { kind:'forage', x:84, pool:['herbs','berries','lemon'], label:'Hierbas del Camino' } ],
    spots:[ { x:26, label:'Arco', title:'Portal del Poniente', text:'El antiguo arco de piedra marca el límite occidental del valle, abierto hacia los campos dorados.' } ]
  },
  olive_chapel: {
    id:'olive_chapel', name:'Ermita de los Olivos', biome:'countryside', groundY:59, left:'west_gate', right:'vineyard_road', ambient:'leaves',
    relic:{ id:'r_bell', x:26, y:51, title:'Campanilla de Bronce', text:'Una pequeña campanilla antigua de bronce hallada junto al olivar.' },
    doors:[ { x:47, target:'interior_herbalist', spawnX:14, label:'Entrar: Cabaña de Doña Rosa' } ],
    nodes:[ { kind:'forage', x:98, pool:['herbs','lemon','olive_oil'], label:'Cosechar Olivos' } ],
    spots:[]
  },
  vineyard_road: {
    id:'vineyard_road', name:'Camino de los Viñedos', biome:'countryside', groundY:59, left:'olive_chapel', right:'viaduct', ambient:'motes',
    nodes:[ { kind:'forage', x:72, pool:['berries','apple','lemon'], label:'Parras del Viñedo' }, { kind:'bug', x:28, pool:['blue_bfly','monarch_bfly'], label:'Atrapar Mariposas' } ],
    spots:[ { x:44, label:'Carreta', title:'Carreta de la Vendimia', text:'Filas ordenadas de parras cubren las lomas tibias hasta el viaducto.' } ]
  },
  viaduct: {
    id:'viaduct', name:'Viaducto de Piedra', biome:'town', groundY:57, left:'vineyard_road', right:'west_station', ambient:'motes',
    nodes:[ { kind:'mine', x:84, pool:['stone','copper_ore'], label:'Picar Piedras' } ],
    spots:[ { x:52, label:'Arcos', title:'Viaducto del Valle', text:'Los grandes arcos de sillería cruzan la hondonada camino a la estación.' } ]
  },
  west_station: {
    id:'west_station', name:'Estación del Valle', biome:'town', groundY:56, left:'viaduct', right:'bakery_alley', ambient:'motes',
    relic:{ id:'r_ticket', x:34, y:47, title:'Boleto de Tren Antiguo', text:'Un boleto de cartón perforado con destino al puerto; aún conserva la tinta azul.' },
    doors:[ { x:56, target:'interior_station', spawnX:98, label:'Entrar: Sala de la Estación' } ],
    nodes:[ { kind:'bench', x:16, label:'Sentarse en el Andén' } ],
    spots:[
      { x:44, label:'Andén', title:'Estación del Valle', text:'El tren de la mañana ya partió hacia el viaducto. El andén queda en calma bajo el tejado verde.' },
      { x:18, label:'Farola', title:'Vía del Oeste', text:'Los rieles brillan al sol y siguen hacia los viñedos del poniente.' }
    ]
  },
  bakery_alley: {
    id:'bakery_alley', name:'Callejón de los Arcos', biome:'town', groundY:59, left:'west_station', right:'clock_tower', ambient:'motes',
    portal:{ x:46, target:'arch_courtyard', spawnX:20, label:'Adentrarse por el Arco ↑' },
    doors:[ { x:84, target:'interior_shop', spawnX:13, label:'Entrar: Tienda de Elena' } ],
    nodes:[ { kind:'bench', x:12, label:'Sentarse en la Banca' } ],
    spots:[]
  },
  clock_tower: {
    id:'clock_tower', name:'Avenida del Reloj', biome:'town', groundY:59, left:'bakery_alley', right:'town_park', ambient:'motes',
    relic:{ id:'r_clock', x:52, y:50, title:'Engranaje del Reloj', text:'Un pequeño engranaje de latón caído bajo la vieja torre del reloj.' },
    doors:[ { x:24, target:'interior_bakery', spawnX:98, label:'Entrar: Horno de la Panadería' }, { x:77, target:'interior_workshop', spawnX:98, label:'Entrar: Taller de Tomás' } ],
    nodes:[ { kind:'bench', x:60, label:'Sentarse en la Banca' } ],
    spots:[ { x:36, label:'Panadería', title:'Avenida del Reloj', text:'El reloj marca la hora tranquila sobre los tejados de terracota.' } ]
  },
  town_park: {
    id:'town_park', name:'Parque de la Glorieta', biome:'town', groundY:59, left:'clock_tower', right:'dojo_orthodox_ext', ambient:'leaves',
    nodes:[ { kind:'bench', x:14, label:'Sentarse en la Banca' }, { kind:'bug', x:30, pool:['blue_bfly','monarch_bfly','beetle'], label:'Atrapar Mariposas' }, { kind:'bench', x:98, label:'Sentarse en la Banca' } ],
    spots:[ { x:56, label:'Glorieta', title:'Glorieta de Piedra', text:'Los vecinos se reúnen aquí los domingos al mediodía para escuchar música.' } ]
  },
  dojo_orthodox_ext: {
    id:'dojo_orthodox_ext', name:'Fachada del Dojo Ortodoxo', biome:'town', groundY:59, left:'town_park', right:'town', ambient:'motes',
    doors:[ { x:56, target:'dojo_orthodox', spawnX:14, label:'Entrar: Dojo Ortodoxo' } ],
    nodes:[ { kind:'bench', x:98, label:'Sentarse en la Banca' } ],
    spots:[ { x:56, label:'Dojo Ortodoxo', title:'Sede del Gremio Ortodoxo', text:'Sede principal de los duelistas ortodoxos. Adentro te esperan el tatami de prácticas, los muñecos y la zona de duelos.' } ]
  },
  town: {
    id:'town', name:'Plaza del Pueblo', biome:'town', groundY:59, left:'dojo_orthodox_ext', right:'market', ambient:'motes',
    doors:[
      { x:21, target:'interior_tavern', spawnX:26, label:'Entrar: Taberna de Marta' },
      { x:97, target:'interior_cabin', spawnX:98, label:'Entrar: Tu Cabaña' }
    ],
    nodes:[ { kind:'board', x:34, label:'Tablón de Encargos' }, { kind:'bench', x:66, label:'Sentarse en la Banca' } ],
    spots:[
      { x:48, label:'Banco', title:'Mirador del Valle', text:'A la izquierda está la Taberna de Marta y a la derecha tu propia Cabaña. Pulsa R cerca de tu compañero para interactuar.' },
      { x:76, label:'Compañero', title:'Compañero de Viaje', text:'«¡Buen día! Presiona C para turnarnos, o pulsa R cerca de mí para abrazarnos, chocar puñitos, brindar o bailar juntos.»' }
    ]
  },
  market: {
    id:'market', name:'Mercado de la Fuente', biome:'town', groundY:59, left:'town', right:'bridge', ambient:'water',
    relic:{ id:'r_market', x:42, y:49, title:'Moneda de la Fuente', text:'Una moneda antigua brilla en el borde húmedo de la fuente de piedra.' },
    doors:[ { x:16, target:'interior_tailor', spawnX:14, label:'Entrar: Sastrería de Lucía' }, { x:42, target:'market_bazaar_lane', spawnX:22, label:'Adentrarse: Callejón de las Especias ↑' }, { x:94, target:'interior_museum', spawnX:14, label:'Entrar: Museo de Nicolás' } ],
    spots:[ { x:20, label:'Fuente', title:'Mercado de la Fuente', text:'A la derecha el edificio de piedra alberga el Museo y Archivo Histórico de Nicolás.' } ]
  },
  bridge: {
    id:'bridge', name:'Puente del Río', biome:'river', groundY:55, left:'market', right:'countryside', ambient:'water',
    waterRegions:[{x:0,y:74,w:118,h:18}],
    doors:[ { x:98, target:'interior_fishmarket', spawnX:98, label:'Entrar: Lonja de Braulio' } ],
    nodes:[ { kind:'fish', x:34, waterX:48, waterY:41, pool:['sardine','trout','old_boot'], label:'Pescar en el Río' }, { kind:'bug', x:24, pool:['dragonfly','blue_bfly'], label:'Atrapar Libélulas' } ],
    spots:[]
  },
  countryside: {
    id:'countryside', name:'Camino del Molino', biome:'countryside', groundY:58, left:'bridge', right:'forest', ambient:'motes',
    portal:{ x:34, target:'orchard_hill', spawnX:22, label:'Subir a la Sierra ↑' },
    relic:{ id:'r_mill', x:94, y:50, title:'Espiga Dorada', text:'Un amuleto de espiga trenzada dejado junto al muro del molino.' },
    doors:[ { x:82, target:'windmill_hill', spawnX:72, label:'Subir Sendero: Colina del Molino ↑' } ],
    nodes:[  ],
    spots:[ { x:54, label:'Hito', title:'Piedra de Camino', text:'Señala el bosque al este y un sendero que asciende hacia la sierra y el observatorio.' } ]
  },
  forest: {
    id:'forest', name:'Arroyo del Bosque', biome:'forest', groundY:54, left:'countryside', right:'ruins', ambient:'leaves',
    waterRegions:[{x:76,y:80,w:56,h:16}],
    portal:{ x:24, target:'deep_forest', spawnX:16, label:'Bosque Profundo ↑' },
    nodes:[ { kind:'forage', x:44, pool:['mushroom','berries','herbs','firewood'], label:'Recolectar Bosque' }, { kind:'fish', x:42, waterX:56, waterY:59, pool:['trout','sardine'], label:'Pescar en el Arroyo' } ],
    spots:[]
  },
  ruins: {
    id:'ruins', name:'Claro de las Ruinas', biome:'ruins', groundY:58, left:'forest', right:'coast', ambient:'motes',
    relic:{ id:'r_ruins', x:30, y:50, title:'Sello Antiguo', text:'Un pequeño relieve de piedra hallado bajo el arco cubierto de hiedra.' },
    doors:[ { x:52, target:'ruins_sanctum', spawnX:16, label:'Cruzar el Arco: Santuario de las Columnas ↑' } ],
    nodes:[ { kind:'mine', x:84, pool:['stone','ammonite','iron_ore'], label:'Excavar Ruinas' } ],
    spots:[ { x:52, label:'Arco', title:'Ruinas del Valle', text:'Restos serenos de un antiguo mirador de piedra; sus hallazgos se donan al Museo de Nicolás en el Mercado.' } ]
  },
  coast: {
    id:'coast', name:'Costa del Acantilado', biome:'coast', groundY:58, left:'ruins', right:'lighthouse', ambient:'water',
    waterRegions:[{x:64,y:68,w:160,h:20}],
    nodes:[ { kind:'fish', x:68, waterX:84, waterY:38, pool:['sardine','seabass','crab','bottle_note'], label:'Pescar desde la Costa' }, { kind:'mine', x:26, pool:['crystal_salt','stone','ammonite'], label:'Rocas Salinas' } ],
    spots:[ { x:50, label:'Barandal', title:'Brisa Marina', text:'El camino costero desciende suavemente hacia el faro del puerto.' } ]
  },
  lighthouse: {
    id:'lighthouse', name:'Faro del Puerto', biome:'coast', groundY:51, left:'coast', right:null, maxX:88, ambient:'water',
    waterRegions:[{x:118,y:66,w:106,h:32},{x:0,y:120,w:186,h:8}],
    relic:{ id:'r_light', x:78, y:47, title:'Lente del Faro', text:'Un pequeño prisma de cristal marino dejado junto al muro del muelle.' },
    doors:[ { x:40, target:'interior_lighthouse', spawnX:22, label:'Entrar: Mirador del Faro' } ],
    portal:{ x:88, target:'harbor_pier', spawnX:14, label:'Zarpar al Muelle en Barca' },
    spots:[]
  },
  harbor_pier: {
    id:'harbor_pier', name:'Muelle de Pescadores', biome:'river', groundY:54, left:null, minX:8, right:'sea_cove', ambient:'water',
    waterRegions:[{x:0,y:66,w:224,h:28},{x:0,y:114,w:224,h:14}],
    portal:{ x:14, target:'lighthouse', spawnX:58, label:'Volver en Barca al Faro' },
    nodes:[ { kind:'fish', x:48, waterX:62, waterY:46, pool:['sardine','seabass','crab','squid','moonfish'], label:'Pescar en el Muelle' } ],
    spots:[ { x:34, label:'Barcas', title:'Barcas Amarradas', text:'Las barcas unen el muelle con el Faro del Puerto. Hacia el este sigue la cala de los acantilados.' } ]
  },
  sea_cove: {
    id:'sea_cove', name:'Cala de los Acantilados', biome:'coast', groundY:60, left:'harbor_pier', right:'tidal_causeway', ambient:'water',
    waterRegions:[{x:0,y:62,w:152,h:28}],
    relic:{ id:'r_cove', x:74, y:52, title:'Caracola de Nácar', text:'Una caracola nacarada depositada por la marea junto al arco de roca caliza.' },
    doors:[ { x:98, target:'sea_grotto', spawnX:20, label:'Entrar al Arco Marino: Gruta de la Marea ↑' } ],
    nodes:[ { kind:'fish', x:36, waterX:50, waterY:47, pool:['seabass','crab','squid','moonfish','bottle_note'], label:'Pescar en la Cala' }, { kind:'mine', x:22, pool:['crystal_salt','ammonite'], label:'Buscar Fósiles' } ],
    spots:[]
  },
  tidal_causeway: {
    id:'tidal_causeway', name:'Calzada de la Marea', biome:'coast', groundY:48, left:'sea_cove', right:'islet_tower', ambient:'water',
    waterRegions:[{x:0,y:60,w:224,h:24}],
    relic:{ id:'r_glass', x:56, y:44, title:'Vidrio Marino', text:'Un fragmento de cristal turquesa pulido durante años por las olas suaves.' },
    nodes:[ { kind:'fish', x:34, waterX:48, waterY:41, pool:['moonfish','squid','king_faro','bottle_note'], label:'Pescar desde la Calzada' } ],
    spots:[]
  },
  islet_tower: {
    id:'islet_tower', name:'Torreón del Islote', biome:'coast', groundY:59, left:'tidal_causeway', right:null, maxX:102, ambient:'water',
    waterRegions:[{x:0,y:62,w:180,h:24}],
    relic:{ id:'r_map', x:72, y:51, title:'Carta Náutica Antigua', text:'Un pequeño pergamino enrollado dentro de un tubo de latón al pie del torreón.' },
    doors:[ { x:96, target:'interior_islet_tower', spawnX:16, label:'Entrar: Cámara del Torreón' } ],
    nodes:[ { kind:'fish', x:46, waterX:28, waterY:39, pool:['moonfish','gold_carp','king_faro','bottle_note'], label:'Pescar en el Islote' } ],
    spots:[ { x:94, label:'Torreón', title:'Confín del Mar', text:'Desde el último islote del este solo se escucha el oleaje y el viento marino.' } ]
  },

  // === DESVÍO DE LA SIERRA (6 ZONAS) ===
  orchard_hill: {
    id:'orchard_hill', name:'Ladera de los Manzanos', biome:'countryside', groundY:59, left:null, right:'windy_summit', ambient:'leaves',
    portal:{ x:20, target:'countryside', spawnX:34, label:'Bajar al Molino ↓' },
    nodes:[ { kind:'forage', x:76, pool:['apple','berries','lemon'], label:'Cosechar Manzanas' }, { kind:'bug', x:38, pool:['beetle','monarch_bfly'], label:'Bichos del Huerto' } ],
    spots:[]
  },
  windy_summit: {
    id:'windy_summit', name:'Mirador de la Cumbre', biome:'coast', groundY:57, left:'orchard_hill', right:'stone_pass', ambient:'motes',
    relic:{ id:'r_summit', x:76, y:50, title:'Brújula de Latón', text:'Una pequeña brújula de bolsillo olvidada sobre el muro de piedra frente al mar.' },
    nodes:[ { kind:'mine', x:46, pool:['stone','copper_ore','iron_ore'], label:'Picar Veta' } ],
    spots:[ { x:24, label:'Señal', title:'Poste del Mirador', text:'El letrero indica el Paso de la Piedra y el viejo observatorio más arriba.' } ]
  },
  stone_pass: {
    id:'stone_pass', name:'Paso de la Piedra', biome:'ruins', groundY:59, left:'windy_summit', right:'alpine_lake', ambient:'motes',
    portal:{ x:58, target:'pass_gorge', spawnX:16, label:'Adentrarse en el Desfiladero ↑' },
    nodes:[ { kind:'mine', x:80, pool:['stone','copper_ore','iron_ore','quartz','crystal_salt'], label:'Picar Veta de Sierra' } ],
    spots:[ { x:24, label:'Hito', title:'Piedras Apiladas', text:'Los caminantes apilan una piedra al cruzar el desfiladero. Un sendero oculto se adentra hacia el cañón.' } ]
  },
  alpine_lake: {
    id:'alpine_lake', name:'Laguna de la Sierra', biome:'river', groundY:60, left:'stone_pass', right:'observatory', ambient:'water',
    waterRegions:[{x:0,y:68,w:224,h:28}],
    relic:{ id:'r_crystal', x:68, y:52, title:'Cuarzo de la Laguna', text:'Un cristal transparente hallado junto a la orilla fría.' },
    nodes:[ { kind:'fish', x:38, waterX:56, waterY:50, pool:['trout','gold_carp','moonfish'], label:'Pescar en la Laguna' } ],
    spots:[]
  },
  observatory: {
    id:'observatory', name:'Observatorio del Monte', biome:'town', groundY:59, left:'alpine_lake', right:'cloud_terrace', ambient:'motes',
    doors:[ { x:87, target:'interior_observatory', spawnX:14, label:'Entrar: Cúpula del Observatorio' } ],
    nodes:[ { kind:'mine', x:26, pool:['quartz','iron_ore'], label:'Buscar Cuarzo' } ],
    spots:[ { x:76, label:'Cúpula', title:'Cúpula de Cobre', text:'El viejo telescopio de bronce apunta hacia las constelaciones.' } ]
  },
  cloud_terrace: {
    id:'cloud_terrace', name:'Terraza de las Nubes', biome:'coast', groundY:57, left:'observatory', right:null, maxX:96, ambient:'motes',
    portal:{ x:16, target:'pass_skybridge', spawnX:92, label:'Bajar al Puente de las Nubes ↓' },
    relic:{ id:'r_sundial', x:76, y:50, title:'Aguja del Reloj Solar', text:'Un pequeño gnomon de bronce grabado con los cuatro vientos de la sierra.' },
    spots:[ { x:56, label:'Reloj', title:'Sobre las Nubes', text:'El punto más alto del valle: el mar de nubes se extiende en silencio.' } ]
  },

  // === RED DEL DESFILADERO EN PROFUNDIDAD (5 ZONAS DESDE PASO DE LA PIEDRA ↑) ===
  pass_gorge: {
    id:'pass_gorge', name:'Cañón de los Ecos', biome:'ruins', groundY:59, left:null, right:'pass_hotspring', ambient:'motes',
    portal:{ x:16, target:'stone_pass', spawnX:58, label:'Volver al Paso de la Piedra ↓' },
    doors:[ { x:46, target:'pass_crystal_mine', spawnX:16, label:'Entrar a la Galería: Mina de Cuarzo ↑' } ],
    nodes:[ { kind:'mine', x:84, pool:['stone','copper_ore','iron_ore','quartz'], label:'Picar Veta del Cañón' } ],
    spots:[ { x:58, label:'Farol', title:'Boca de la Mina', text:'Un antiguo túnel minero excavado en la caliza de la sierra; dentro aún resplandece el cuarzo.' } ]
  },
  pass_hotspring: {
    id:'pass_hotspring', name:'Termas de la Sierra', biome:'river', groundY:58, left:'pass_gorge', right:'pass_hermitage', ambient:'water',
    waterRegions:[{x:62,y:84,w:96,h:18}],
    relic:{ id:'r_thermal', x:72, y:50, title:'Ágata Termal', text:'Una piedra mineral tibia y pulida recogida junto al vapor de las termas altas.' },
    nodes:[
      { kind:'bench', x:12, label:'Descansar junto a las Termas' },
      { kind:'fish', x:56, waterX:52, waterY:48, pool:['trout','gold_carp','moonfish'], label:'Pescar en la Poza Tibia' },
      { kind:'forage', x:92, pool:['herbs','mushroom','pine_resin'], label:'Hierbas Termales' }
    ],
    spots:[ { x:38, label:'Termas', title:'Aguas Termales', text:'El vapor tibio de la sierra mantiene estas pozas turquesa templadas incluso bajo las estrellas.' } ]
  },
  pass_hermitage: {
    id:'pass_hermitage', name:'Ermita del Viento', biome:'town', groundY:58, left:'pass_hotspring', right:'pass_skybridge', ambient:'motes',
    nodes:[
      { kind:'bench', x:90, label:'Sentarse en el Mirador' }
    ],
    spots:[ { x:56, label:'Ermita', title:'Ermita del Viento', text:'Los pastores encendían estos faroles para guiar a los viajeros cuando la niebla cubría la cordillera.' } ]
  },
  pass_skybridge: {
    id:'pass_skybridge', name:'Puente de las Nubes', biome:'coast', groundY:53, left:'pass_hermitage', right:null, maxX:98, ambient:'motes',
    portal:{ x:94, target:'cloud_terrace', spawnX:16, label:'Subir Sendero: Terraza de las Nubes ↑' },
    relic:{ id:'r_feather_eagle', x:54, y:47, title:'Pluma de Águila Serrana', text:'Una pluma dorada arrastrada por las corrientes cálidas sobre los arcos de piedra.' },
    nodes:[ { kind:'bug', x:36, pool:['monarch_bfly','firefly','blue_bfly'], label:'Insectos de Altura' } ],
    spots:[ { x:68, label:'Abismo', title:'Puente sobre las Nubes', text:'Los arcos antiguos cruzan sobre el mar de nubes y suben directamente hacia la Terraza de las Nubes.' } ]
  },
  pass_crystal_mine: {
    id:'pass_crystal_mine', name:'Galería de Cuarzo', biome:'ruins', groundY:56, minX:10, maxX:102, left:null, right:null, ambient:'motes',
    doors:[ { x:14, target:'pass_gorge', spawnX:46, label:'Salir de la Galería: Cañón de los Ecos ↓' } ],
    relic:{ id:'r_geode', x:70, y:50, title:'Geoda de Amatista', text:'Una geoda hueca repleta de diminutos cristales violetas que brillan en la penumbra.' },
    nodes:[
      { kind:'mine', x:52, pool:['quartz','iron_ore','copper_ore','crystal_salt','ammonite'], label:'Picar Veta de Cuarzo' },
      { kind:'mine', x:88, pool:['quartz','crystal_salt','iron_ore'], label:'Cristales Profundos' }
    ],
    spots:[ { x:66, label:'Poza', title:'Manantial Subterráneo', text:'El agua mineral refleja el brillo azulado y violeta de las vetas de cuarzo puro.' } ]
  },

  // === DESVÍO DEL BOSQUE PROFUNDO (6 ZONAS) ===
  deep_forest: {
    id:'deep_forest', name:'Robles Antiguos', biome:'forest', groundY:58, left:null, right:'waterfall', ambient:'leaves',
    portal:{ x:16, target:'forest', spawnX:24, label:'Volver al Camino ↓' },
    nodes:[ { kind:'forage', x:48, pool:['mushroom','firewood','pine_resin','herbs'], label:'Recolectar Robles' }, { kind:'bug', x:78, pool:['firefly','beetle','blue_bfly'], label:'Atrapar Insectos' } ],
    spots:[]
  },
  waterfall: {
    id:'waterfall', name:'Cascada Oculta', biome:'river', groundY:58, left:'deep_forest', right:'moss_shrine', ambient:'water',
    waterRegions:[{x:66,y:82,w:72,h:18}],
    relic:{ id:'r_water', x:68, y:50, title:'Guijarro Azul', text:'Una piedra pulida por la cascada que refleja el cielo como un espejo.' },
    doors:[ { x:54, target:'waterfall_cavern', spawnX:24, label:'Pasar tras la Cascada: Cueva Cristalina ↑' } ],
    nodes:[ { kind:'fish', x:34, waterX:52, waterY:50, pool:['trout','gold_carp'], label:'Pescar en la Poza' }, { kind:'bug', x:78, pool:['dragonfly','firefly'], label:'Atrapar Libélulas' } ],
    spots:[]
  },
  moss_shrine: {
    id:'moss_shrine', name:'Santuario del Musgo', biome:'forest', groundY:58, left:'waterfall', right:'canopy_bridge', ambient:'motes',
    nodes:[ { kind:'forage', x:54, pool:['mushroom','herbs','pine_resin'], label:'Hongos del Musgo' }, { kind:'bug', x:80, pool:['firefly','monarch_bfly'], label:'Atrapar Luciérnagas' } ],
    spots:[ { x:24, label:'Monolito', title:'Estela del Bosque', text:'Una piedra tallada hace siglos descansa bajo un rayo de sol tibio.' } ]
  },
  canopy_bridge: {
    id:'canopy_bridge', name:'Puente Colgante', biome:'river', groundY:52, left:'moss_shrine', right:'ancient_hollow', ambient:'leaves',
    relic:{ id:'r_bridge', x:58, y:48, title:'Pluma de Halcón', text:'Una pluma ligera posada entre las cuerdas gastadas del puente.' },
    spots:[ { x:30, label:'Barranco', title:'Mirador de las Copas', text:'El viento mueve las tablas suspendidas hacia el corazón del bosque.' } ]
  },
  ancient_hollow: {
    id:'ancient_hollow', name:'Árbol Milenario', biome:'forest', groundY:59, left:'canopy_bridge', right:'forest_glade', ambient:'leaves',
    relic:{ id:'r_acorn', x:68, y:50, title:'Bellota de Ámbar', text:'Una resina dorada con forma de bellota resguardada entre las raíces.' },
    doors:[ { x:54, target:'hollow_heart', spawnX:14, label:'Entrar al Tronco: Corazón del Roble ↑' } ],
    nodes:[ { kind:'bench', x:56, label:'Sentarse bajo el Roble' }, { kind:'forage', x:78, pool:['pine_resin','firewood','mushroom','berries'], label:'Raíces Antiguas' } ],
    spots:[]
  },
  forest_glade: {
    id:'forest_glade', name:'Pradera de los Ciervos', biome:'countryside', groundY:59, left:'ancient_hollow', right:null, maxX:102, ambient:'motes',
    nodes:[ { kind:'forage', x:30, pool:['herbs','berries','mushroom'], label:'Hierbas del Claro' }, { kind:'bug', x:76, pool:['blue_bfly','monarch_bfly','firefly'], label:'Atrapar Mariposas' } ],
    spots:[ { x:54, label:'Pradera', title:'Claro Escondido', text:'Flores silvestres y brisa tibia cierran el rincón más sereno del bosque profundo.' } ]
  },

  // === BARRIO TRAS EL ARCO (4 ZONAS EN PROFUNDIDAD DESDE CALLEJÓN DE LOS ARCOS ↑) ===
  arch_courtyard: {
    id:'arch_courtyard', name:'Patio de los Naranjos', biome:'town', groundY:59, left:null, right:'arch_lantern_lane', ambient:'motes',
    portal:{ x:18, target:'bakery_alley', spawnX:46, label:'Volver al Callejón ↓' },
    nodes:[ { kind:'forage', x:38, pool:['lemon','apple','herbs'], label:'Cosechar Cítricos' } ],
    spots:[ { x:68, label:'Fuente', title:'Fuente de los Naranjos', text:'Un patio escondido tras el arco de piedra donde el aroma a azahar y naranjas llena la tarde.' } ]
  },
  arch_lantern_lane: {
    id:'arch_lantern_lane', name:'Pasaje de los Faroles', biome:'town', groundY:59, left:'arch_courtyard', right:'arch_bell_square', ambient:'motes',
    relic:{ id:'r_lantern', x:56, y:50, title:'Farol de Cobre Antiguo', text:'Un pequeño farol labrado del barrio viejo que aún huele a cera de abeja.' },
    doors:[ { x:56, target:'arch_hidden_garden', spawnX:12, label:'Subir Callejón: Jardín Secreto ↑' } ],
    nodes:[ { kind:'bench', x:20, label:'Sentarse en el Pasaje' }, { kind:'bug', x:78, pool:['firefly','blue_bfly'], label:'Atrapar Luciérnagas' } ],
    spots:[ { x:30, label:'Banco', title:'Callejuela Alta', text:'Los faroles colgantes iluminan las fachadas del casco viejo cuando cae el atardecer.' } ]
  },
  arch_bell_square: {
    id:'arch_bell_square', name:'Plazuela del Campanario', biome:'town', groundY:59, left:'arch_lantern_lane', right:'arch_sea_balcony', ambient:'leaves',
    portal:{ x:22, target:'city_citadel_terrace', spawnX:92, label:'Cruzar Arco: Balcón de la Alcazaba ↓' },
    nodes:[ { kind:'forage', x:52, pool:['herbs','berries'], label:'Flores de Bugambilia' }, { kind:'bench', x:68, label:'Sentarse en la Plazuela' } ],
    spots:[
      { x:24, label:'Cerámica', title:'Puesto de Alfarería', text:'Vasijas y jarras de barro secándose al sol bajo el toldo rojo.' },
      { x:88, label:'Campanario', title:'Campanario Viejo', text:'Su campana solía avisar a los marineros cuando cambiaba la marea.' }
    ]
  },
  arch_sea_balcony: {
    id:'arch_sea_balcony', name:'Mirador Secreto del Arco', biome:'coast', groundY:57, left:'arch_bell_square', right:null, maxX:102, ambient:'water',
    waterRegions:[{x:34,y:64,w:190,h:20}],
    relic:{ id:'r_arch_key', x:26, y:50, title:'Llave Antigua del Arco', text:'Una llave de hierro forjado hallada al pie del mirador colgado sobre el mar.' },
    nodes:[ { kind:'bench', x:84, label:'Sentarse a Mirar el Mar' } ],
    spots:[ { x:84, label:'Banco', title:'Balcón sobre el Mar', text:'El rincón más tranquilo del casco viejo: desde aquí el océano parece infinito.' } ]
  },

  // === 8 INTERIORES CAMINABLES (PUERTAS, CAMAS, FOGONES Y ESCALERAS AUDITADOS AL PÍXEL) ===
  interior_tavern: {
    id:'interior_tavern', name:'Taberna y Posada de Marta', biome:'town', interior:true, groundY:59, minX:10, maxX:102, left:null, right:null, ambient:'motes',
    doors:[ { x:26, target:'town', spawnX:21, label:'Salir: Plaza del Pueblo' } ],
    nodes:[ { kind:'cook', x:12, label:'Cocinar en Fogón' }, { kind:'bed', x:96, price:15, label:'Subir a Dormir (15💰)' } ],
    spots:[]
  },
  interior_shop: {
    id:'interior_shop', name:'Tienda General de Elena', biome:'town', interior:true, groundY:59, minX:8, maxX:102, left:null, right:null, ambient:'motes',
    doors:[ { x:11, target:'bakery_alley', spawnX:84, label:'Salir: Callejón de los Arcos' } ],
    nodes:[], spots:[ { x:44, label:'Estantes', title:'Provisiones del Valle', text:'Harina, especias, herramientas y muebles listos para tu cabaña.' } ]
  },
  interior_fishmarket: {
    id:'interior_fishmarket', name:'Lonja del Puente de Braulio', biome:'town', interior:true, groundY:59, minX:10, maxX:104, left:null, right:null, ambient:'motes',
    doors:[ { x:101, target:'bridge', spawnX:98, label:'Salir: Puente del Río' } ],
    nodes:[], spots:[ { x:46, label:'Cajas', title:'Pescado del Día', text:'Hielo picado y cajas recién traídas de la bahía y el río.' } ]
  },
  interior_workshop: {
    id:'interior_workshop', name:'Taller de Tomás', biome:'town', interior:true, groundY:59, minX:12, maxX:104, left:null, right:null, ambient:'motes',
    doors:[ { x:101, target:'clock_tower', spawnX:77, label:'Salir: Avenida del Reloj' } ],
    nodes:[], spots:[ { x:26, label:'Fragua y Yunque', title:'Fragua de Tomás', text:'Brasas encendidas, herramientas de acero templado y planos de carpintería.' } ]
  },
  dojo_orthodox: {
    id:'dojo_orthodox', name:'Dojo Ortodoxo', biome:'town', interior:true, isDojo:true, dojoGuild:'orthodox',
    worldWidth:256, groundY:55, minX:8, maxX:246, left:null, right:null, ambient:'motes',
    tatamiZone:{ x1:52, x2:234 },
    doors:[ { x:10, target:'dojo_orthodox_ext', spawnX:56, label:'Salir: Fachada del Dojo Ortodoxo' } ],
    nodes:[],
    spots:[
      { x:36, label:'Recepción', title:'Recepción del Dojo Ortodoxo', text:'Registro de duelistas y armero de espadas de madera. Pulsa [U] para unirte al Gremio Ortodoxo.' },
      { x:190, label:'Gradas', title:'Tatami de Duelos', text:'Zona despejada frente a las gradas para combates de entrenamiento con espada de madera. Pulsa [B] cerca de otro jugador para retarlo.' }
    ]
  },
  dojo_martial: {
    id:'dojo_martial', name:'Dojo de Artes Marciales', biome:'town', interior:true, isDojo:true, dojoGuild:'martial',
    worldWidth:256, groundY:55, minX:8, maxX:246, left:null, right:null, ambient:'motes',
    tatamiZone:{ x1:52, x2:236 },
    doors:[ { x:10, target:'dojo_martial_ext', spawnX:56, label:'Salir: Fachada del Dojo de Artes Marciales' } ],
    nodes:[],
    spots:[
      { x:36, label:'Recepción', title:'Recepción del Dojo de Artes Marciales', text:'Registro de luchadores a puño limpio y vendas de entrenamiento. Pulsa [U] para unirte al Gremio Marcial.' },
      { x:190, label:'Sacos', title:'Tatami de Entrenamiento', text:'Zona de makiwaras, sacos pesados y combates a puño limpio frente a las gradas.' }
    ]
  },
  dojo_swordsmen: {
    id:'dojo_swordsmen', name:'Dojo de Espadachines', biome:'town', interior:true, isDojo:true, dojoGuild:'swordsmen',
    worldWidth:256, groundY:55, minX:8, maxX:246, left:null, right:null, ambient:'motes',
    tatamiZone:{ x1:52, x2:236 },
    doors:[ { x:10, target:'dojo_swordsmen_ext', spawnX:56, label:'Salir: Fachada del Dojo de Espadachines' } ],
    nodes:[],
    spots:[
      { x:36, label:'Recepción', title:'Recepción del Dojo de Espadachines', text:'Registro de esgrimistas, pergaminos de técnica y préstamos de espadas de madera. Pulsa [U] para unirte al Gremio de Espadachines.' },
      { x:140, label:'Tatami', title:'Tatami de Esgrima', text:'Sala noble de práctica de esgrima pura con espada de madera. Precisión, alcance y paradas técnicas.' }
    ]
  },
  interior_museum: {
    id:'interior_museum', name:'Museo y Archivo de Nicolás', biome:'town', interior:true, groundY:59, minX:10, maxX:102, left:null, right:null, ambient:'motes',
    doors:[ { x:13, target:'market', spawnX:94, label:'Salir: Mercado de la Fuente' } ],
    nodes:[], spots:[ { x:84, label:'Vitrinas', title:'Archivo del Valle', text:'Aquí se exhiben tus fósiles, insectos raros y reliquias donadas.' } ]
  },
  interior_lighthouse: {
    id:'interior_lighthouse', name:'Mirador del Faro', biome:'town', interior:true, groundY:59, minX:12, maxX:102, left:null, right:null, ambient:'motes',
    doors:[ { x:22, target:'lighthouse', spawnX:39, label:'Bajar Escaleras: Faro del Puerto' } ],
    nodes:[], spots:[ { x:96, label:'Bitácora', title:'Cuaderno del Faro', text:'Registros de mareas, barcos y tormentas de los últimos cuarenta años.' } ]
  },
  interior_cabin: {
    id:'interior_cabin', name:'Cabaña del Jugador', biome:'town', interior:true, groundY:59, minX:10, maxX:104, left:null, right:null, ambient:'motes',
    doors:[ { x:101, target:'town', spawnX:97, label:'Salir: Plaza del Pueblo' } ],
    nodes:[ { kind:'bed', x:26, price:0, label:'Dormir en tu Cama' }, { kind:'cook', x:86, label:'Cocinar en tu Fogón' } ],
    spots:[]
  },
  interior_herbalist: {
    id:'interior_herbalist', name:'Cabaña de Doña Rosa', biome:'town', interior:true, groundY:59, minX:8, maxX:102, left:null, right:null, ambient:'motes',
    doors:[ { x:11, target:'olive_chapel', spawnX:47, label:'Salir: Ermita de los Olivos' } ],
    nodes:[ { kind:'cook', x:96, label:'Caldero de Infusiones' } ],
    spots:[]
  },
  west_valley_road: {
    id:'west_valley_road', name:'Calzada de los Cipreses', biome:'countryside', groundY:57, minX:8, maxX:104, left:null, right:null, ambient:'leaves',
    doors:[ { x:80, target:'west_gate', spawnX:30, label:'Volver por el Arco: Portal del Poniente ↓' } ],
    relic:{ id:'r_milestone', x:16, y:50, title:'Miliario Romano', text:'Una piedra milenaria grabada en latín que marcaba las leguas hacia el viejo puerto.' },
    nodes:[ { kind:'forage', x:30, pool:['herbs','lemon','berries'], label:'Recoger Hierbas de la Calzada' }, { kind:'bug', x:56, pool:['blue_bfly','firefly'], label:'Atrapar Escarabajos' } ],
    spots:[ { x:44, label:'Acueducto', title:'Ruinas del Acueducto', text:'A lo lejos se alzan los arcos de piedra que llevaban agua fresca al valle.' } ]
  },
  interior_station: {
    id:'interior_station', name:'Sala de la Estación', biome:'town', interior:true, groundY:59, minX:12, maxX:104, left:null, right:null, ambient:'motes',
    doors:[ { x:102, target:'west_station', spawnX:56, label:'Salir: Estación del Valle' } ],
    relic:{ id:'r_whistle', x:24, y:51, title:'Silbato del Jefe de Estación', text:'Un silbato de latón bruñido guardado tras la rejilla de la vieja taquilla.' },
    nodes:[ { kind:'bench', x:52, label:'Sentarse en la Sala de Espera' } ], spots:[]
  },
  interior_tailor: {
    id:'interior_tailor', name:'Sastrería de Lucía', biome:'town', interior:true, groundY:59, minX:10, maxX:102, left:null, right:null, ambient:'motes',
    doors:[ { x:14, target:'market', spawnX:16, label:'Salir: Mercado de la Fuente' } ],
    nodes:[
      { kind:'wardrobe', shop:true, x:38, label:'Mostrador de Atuendos' },
      { kind:'wardrobe', shop:true, x:94, label:'Espejo Probador (Cambiar Estilo)' }
    ],
    spots:[ { x:68, label:'Percheros', title:'Colección del Valle', text:'Abrigos y túnicas teñidos a mano para todos los viajeros del valle.' } ]
  },
  interior_bakery: {
    id:'interior_bakery', name:'Horno de la Panadería', biome:'town', interior:true, groundY:59, minX:10, maxX:104, left:null, right:null, ambient:'motes',
    doors:[ { x:102, target:'clock_tower', spawnX:24, label:'Salir: Avenida del Reloj' } ],
    nodes:[ { kind:'cook', x:22, label:'Hornear en el Horno de Leña' }, { kind:'forage', x:66, pool:['flour','butter_egg'], label:'Sacos de Harina Fresca' } ],
    spots:[ { x:48, label:'Mostrador', title:'Pan Recién Horneado', text:'Hogazas crujientes y bollos dorados que perfuman toda la avenida.' } ]
  },
  market_bazaar_lane: {
    id:'market_bazaar_lane', name:'Callejón de las Especias', biome:'town', groundY:58, minX:10, maxX:102, left:null, right:null, ambient:'motes',
    portal:{ x:64, target:'city_canal', spawnX:16, label:'Adentrarse en el Casco Antiguo ↑' },
    doors:[ { x:20, target:'market', spawnX:42, label:'Volver por el Arco: Mercado de la Fuente ↓' } ],
    relic:{ id:'r_spice_jar', x:86, y:50, title:'Ánfora de Azafrán', text:'Una pequeña ánfora de barro esmaltado con aroma a especias de ultramar.' },
    nodes:[ { kind:'forage', x:52, pool:['herbs','sea_salt','lemon','olive_oil'], label:'Puestos de Especias' } ],
    spots:[ { x:70, label:'Alfarería', title:'Cerámica Artesanal', text:'Cántaros, ollas y cuencos torneados a mano por los alfareros del barrio.' } ]
  },

  // === PROFUNDIDADES DE LA CIUDAD / CASCO ANTIGUO (6 ZONAS DESDE CALLEJÓN DE LAS ESPECIAS ↑) ===
  city_canal: {
    id:'city_canal', name:'Ribera de los Canales', biome:'river', groundY:59, left:null, right:'city_plaza_theater', ambient:'water',
    waterRegions:[{x:0,y:90,w:200,h:16}],
    boats:[ { x:32, y:51 } ],
    doors:[ { x:94, target:'city_cistern', spawnX:14, label:'Bajar al Canal: Cisterna Antigua ↓' } ],
    portal:{ x:16, target:'market_bazaar_lane', spawnX:64, label:'Volver al Callejón de las Especias ↓' },
    nodes:[
      { kind:'fish', x:44, waterX:44, waterY:52, pool:['sardine','trout','gold_carp','bottle_note'], label:'Pescar en el Canal' },
      { kind:'bench', x:84, label:'Descansar junto al Puente' }
    ],
    spots:[ { x:32, label:'Barca', title:'Canales del Casco Antiguo', text:'Las barcas de madera recorren los canales viejos bajo los balcones llenos de flores.' } ]
  },
  city_plaza_theater: {
    id:'city_plaza_theater', name:'Plazuela del Teatro', biome:'town', groundY:59, left:'city_canal', right:'city_craftsmen', ambient:'motes',
    doors:[
      { x:56, target:'interior_theater', spawnX:12, label:'Entrar: Gran Teatro del Valle ↑' },
      { x:106, target:'city_library', spawnX:12, label:'Entrar: Biblioteca del Archivo ↑' }
    ],
    relic:{ id:'r_theater_mask', x:86, y:51, title:'Máscara de Terracota', text:'Una pequeña máscara teatral esmaltada del antiguo anfiteatro del casco viejo.' },
    nodes:[ { kind:'bench', x:18, label:'Sentarse en el Escenario' } ],
    spots:[ { x:18, label:'Teatro', title:'Escenario al Aire Libre', text:'Aquí se celebran serenatas y lecturas poéticas bajo los faroles cada anochecer.' } ]
  },
  city_craftsmen: {
    id:'city_craftsmen', name:'Calle de los Gremios', biome:'town', groundY:59, left:'city_plaza_theater', right:'dojo_swordsmen_ext', ambient:'motes',
    doors:[],
    nodes:[ { kind:'forage', x:76, pool:['copper_ore','iron_ore','herbs','pine_resin'], label:'Sobras de los Talleres' } ],
    spots:[
      { x:48, label:'Relojero', title:'Gremio de Relojeros', text:'Engranajes de latón y péndulos afinados a mano llenan el escaparate del maestro relojero.' },
      { x:92, label:'Alfarero', title:'Taller de Alfarería', text:'Ánforas de barro rojo y jarras esmaltadas secándose bajo el toldo azul.' }
    ]
  },
  dojo_swordsmen_ext: {
    id:'dojo_swordsmen_ext', name:'Fachada del Dojo de Espadachines', biome:'town', groundY:59, left:'city_craftsmen', right:'city_citadel_terrace', ambient:'motes',
    doors:[ { x:56, target:'dojo_swordsmen', spawnX:14, label:'Entrar: Dojo de Espadachines' } ],
    nodes:[],
    spots:[
      { x:56, label:'Dojo Espadachines', title:'Sede del Gremio de Espadachines', text:'Elegante academia de esgrima con fachadas de travertino y estandartes esmeralda. Adentro aguarda el tatami continuo.' },
      { x:18, label:'Armero', title:'Armero de Práctica', text:'Espadas de madera pulida alineadas bajo la logia arqueada para los duelos de precisión.' },
      { x:92, label:'Tablón', title:'Tablón del Gremio', text:'Reglamentos de esgrima, horarios de práctica y desafíos anunciados en pergamino.' }
    ]
  },
  city_citadel_terrace: {
    id:'city_citadel_terrace', name:'Balcón de la Alcazaba', biome:'town', groundY:59, left:'dojo_swordsmen_ext', right:null, maxX:98, ambient:'motes',
    portal:{ x:92, target:'arch_bell_square', spawnX:22, label:'Cruzar Arco: Plazuela del Campanario ↑' },
    relic:{ id:'r_citadel_crest', x:46, y:50, title:'Escudo de la Alcazaba', text:'Un antiguo blasón de bronce con el faro y las olas grabado por los fundadores.' },
    nodes:[
      { kind:'bench', x:72, label:'Contemplar los Tejados' }
    ],
    spots:[ { x:56, label:'Muralla', title:'Mirador de la Alcazaba', text:'Desde la muralla alta se dominan todos los tejados de terracota, los campanarios y el mar.' } ]
  },
  interior_theater: {
    id:'interior_theater', name:'Gran Teatro del Valle', biome:'town', interior:true, groundY:59, minX:10, maxX:102, left:null, right:null, ambient:'motes',
    doors:[ { x:12, target:'city_plaza_theater', spawnX:56, label:'Salir: Plazuela del Teatro ↓' } ],
    relic:{ id:'r_golden_ticket', x:72, y:50, title:'Entrada Dorada del Estreno', text:'Un boleto grabado en pan de oro de la noche inaugural del Gran Teatro del Valle.' },
    nodes:[
      { kind:'bench', x:38, label:'Sentarse en las Butacas' },
      { kind:'stage', x:86, label:'Tocar Música en el Escenario' }
    ],
    spots:[
      { x:38, label:'Butacas', title:'Platea de Terciopelo', text:'Filas de butacas carmesí bajo las lámparas de latón esperan la siguiente función nocturna.' },
      { x:88, label:'Escenario', title:'Telón del Puerto Estrellado', text:'Un telón pintado a mano retrata la bahía bajo la luna llena, iluminado por las candilejas del proscenio.' }
    ]
  },
  city_library: {
    id:'city_library', name:'Biblioteca del Archivo', biome:'town', interior:true, groundY:59, minX:10, maxX:102, left:null, right:null, ambient:'motes',
    doors:[ { x:12, target:'city_plaza_theater', spawnX:106, label:'Salir: Plazuela del Teatro ↓' } ],
    relic:{ id:'r_star_atlas', x:84, y:50, title:'Atlas Celeste del Valle', text:'Un cuaderno cosido a mano con mapas antiguos de las constelaciones y el faro.' },
    nodes:[ { kind:'bench', x:74, label:'Leer en el Escritorio del Archivo' } ],
    spots:[
      { x:34, label:'Estantes', title:'Crónicas del Valle', text:'Siglos de cartas náuticas, diarios de fareros y recetas tradicionales descansan en estos anaqueles.' },
      { x:68, label:'Globo', title:'Globo Terráqueo Antiguo', text:'Un globo de latón y pergamino que marca las viejas rutas comerciales del Mediterráneo.' }
    ]
  },
  city_cistern: {
    id:'city_cistern', name:'Cisterna Antigua', biome:'river', groundY:59, minX:10, maxX:102, left:null, right:null, ambient:'water',
    waterRegions:[{x:26,y:94,w:198,h:22}],
    doors:[ { x:14, target:'city_canal', spawnX:94, label:'Subir al Canal: Ribera de los Canales ↑' } ],
    relic:{ id:'r_roman_coin', x:72, y:51, title:'Dracma del Acueducto', text:'Una moneda de plata antigua hallada entre las columnas sumergidas de la cisterna.' },
    nodes:[
      { kind:'fish', x:52, waterX:52, waterY:52, pool:['moonfish','gold_carp','old_boot','bottle_note'], label:'Pescar en la Cisterna' },
      { kind:'mine', x:94, pool:['ammonite','quartz','crystal_salt','stone'], label:'Excavar Muros Antiguos' }
    ],
    spots:[ { x:60, label:'Columnas', title:'Bóveda Subterránea', text:'El antiguo aljibe abovedado recoge agua cristalina de la sierra bajo toda la ciudad vieja.' } ]
  },
  windmill_hill: {
    id:'windmill_hill', name:'Colina del Molino', biome:'countryside', groundY:57, minX:10, maxX:102, left:null, right:null, ambient:'leaves',
    doors:[ { x:96, target:'countryside', spawnX:82, label:'Bajar Sendero: Camino del Molino ↓' } ],
    nodes:[ { kind:'forage', x:42, pool:['flour','herbs','apple','berries'], label:'Sacos de Trigo del Molino' }, { kind:'bug', x:92, pool:['blue_bfly','dragonfly'], label:'Mariposas del Trigal' } ],
    spots:[ { x:28, label:'Molino', title:'Viejo Molino de Viento', text:'Sus aspas de madera y lona giran suavemente con la brisa que sube del mar.' } ]
  },
  ruins_sanctum: {
    id:'ruins_sanctum', name:'Santuario de las Columnas', biome:'ruins', groundY:58, minX:10, maxX:102, left:null, right:null, ambient:'motes',
    doors:[ { x:14, target:'ruins', spawnX:52, label:'Volver por el Arco: Claro de las Ruinas ↓' } ],
    relic:{ id:'r_sundial', x:56, y:49, title:'Aguja del Reloj Solar', text:'El gnomon de bronce del altar solar antiguo; señala el mediodía exacto del solsticio.' },
    nodes:[ { kind:'mine', x:86, pool:['ammonite','quartz','stone'], label:'Excavar Columnas Caídas' } ],
    spots:[ { x:40, label:'Columnas', title:'Columnata de Mármol', text:'Restos de un templo solar cubierto de hiedra y bañado por la luz de la tarde.' } ]
  },
  sea_grotto: {
    id:'sea_grotto', name:'Gruta de la Marea', biome:'coast', groundY:58, minX:12, maxX:100, left:null, right:null, ambient:'motes',
    waterRegions:[{x:0,y:74,w:186,h:24}],
    doors:[ { x:16, target:'sea_cove', spawnX:98, label:'Salir por el Arco: Cala de los Acantilados ↓' } ],
    relic:{ id:'r_pearl', x:76, y:50, title:'Perla de la Gruta', text:'Una perla iridiscente escondida entre los cofres náufragos de la gruta marina.' },
    nodes:[ { kind:'fish', x:64, waterX:46, waterY:51, pool:['moonfish','squid','king_faro','bottle_note'], label:'Pescar en la Poza Luminosa' }, { kind:'mine', x:90, pool:['quartz','crystal_salt','ammonite'], label:'Cristales de la Gruta' } ],
    spots:[]
  },
  interior_islet_tower: {
    id:'interior_islet_tower', name:'Cámara del Torreón', biome:'town', interior:true, groundY:59, minX:10, maxX:100, left:null, right:null, ambient:'motes',
    doors:[ { x:14, target:'islet_tower', spawnX:96, label:'Salir: Torreón del Islote' } ],
    relic:{ id:'r_spyglass', x:82, y:50, title:'Catalejo del Vigía', text:'Un antiguo catalejo de latón que reposaba sobre los mapas náuticos del torreón.' },
    nodes:[], spots:[ { x:56, label:'Ventanal', title:'Vigía del Horizonte', text:'Desde este arco de piedra se divisan las corrientes y barcos que cruzan la bahía.' } ]
  },
  interior_observatory: {
    id:'interior_observatory', name:'Cúpula del Observatorio', biome:'town', interior:true, groundY:56, minX:8, maxX:102, left:null, right:null, ambient:'motes',
    doors:[ { x:11, target:'observatory', spawnX:87, label:'Salir: Observatorio del Monte' } ],
    relic:{ id:'r_astrolabe', x:40, y:48, title:'Astrolabio de la Cumbre', text:'Un delicado astrolabio de latón calibrado para las estrellas del hemisferio costero.' },
    nodes:[], spots:[ { x:60, label:'Telescopio', title:'Gran Refractor de Latón', text:'Apunta hacia el cielo despejado de la sierra; por la noche revela las constelaciones del faro.' } ]
  },
  waterfall_cavern: {
    id:'waterfall_cavern', name:'Cueva tras la Cascada', biome:'forest', groundY:57, minX:12, maxX:102, left:null, right:null, ambient:'motes',
    waterRegions:[{x:24,y:94,w:150,h:20}],
    doors:[ { x:20, target:'waterfall', spawnX:54, label:'Salir tras el Agua: Cascada Oculta ↓' } ],
    nodes:[ { kind:'fish', x:48, waterX:64, waterY:48, pool:['gold_carp','trout','moonfish'], label:'Pescar en el Manantial' }, { kind:'mine', x:92, pool:['quartz','iron_ore','ammonite'], label:'Cristales Ámbar' } ],
    spots:[]
  },
  hollow_heart: {
    id:'hollow_heart', name:'Corazón del Roble', biome:'forest', interior:true, groundY:58, minX:8, maxX:100, left:null, right:null, ambient:'motes',
    doors:[ { x:10, target:'ancient_hollow', spawnX:54, label:'Salir del Tronco: Árbol Milenario ↓' } ],
    relic:{ id:'r_amber_heart', x:56, y:49, title:'Corazón de Ámbar', text:'Una gema de resina milenaria que brilla suavemente sobre el altar del viejo roble.' },
    nodes:[ { kind:'forage', x:88, pool:['herbs','mushroom','pine_resin','berries'], label:'Frascos del Santuario' } ],
    spots:[]
  },
  arch_hidden_garden: {
    id:'arch_hidden_garden', name:'Jardín Secreto de la Muralla', biome:'town', groundY:56, minX:10, maxX:102, left:null, right:null, ambient:'leaves',
    doors:[ { x:10, target:'arch_lantern_lane', spawnX:56, label:'Volver por el Sendero: Pasaje de los Faroles ↓' } ],
    nodes:[ { kind:'forage', x:52, pool:['herbs','lemon','berries'], label:'Buganvilias y Cítricos' }, { kind:'bench', x:72, label:'Sentarse en el Jardín' }, { kind:'bug', x:88, pool:['blue_bfly','firefly'], label:'Mariposas del Mirador' } ],
    spots:[ { x:72, label:'Banca', title:'Terraza de la Muralla', text:'Un rincón silencioso cubierto de buganvilias con vista directa al mar.' } ]
  }
};

// === ENGINE_CORE.JS: AUDIO, ESTADO, INVENTARIO, 55 ENCARGOS, RED MULTIJUGADOR, FÍSICA Y RENDER PIXEL-PERFECT ===

const audio = {
  ctx: null, muted: false, footAlt: false, noiseBuf: null, ambTimer: 2.0,
  notes: [261.63, 293.66, 329.63, 392.00, 440.00, 523.25],
  init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const len = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, len, len);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  },
  tone(freq, dur, type='triangle', vol=0.05, delay=0, slideTo=null) {
    if (this.muted || !this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.014, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain); gain.connect(this.ctx.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  },
  noise(dur, filterFreq, vol=0.04, delay=0, q=1.5) {
    if (this.muted || !this.ctx || !this.noiseBuf) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass'; flt.frequency.setValueAtTime(filterFreq, t0); flt.Q.setValueAtTime(q, t0);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(flt); flt.connect(gain); gain.connect(this.ctx.destination);
    src.start(t0); src.stop(t0 + dur + 0.02);
  },
  step(biome) {
    this.footAlt = !this.footAlt;
    const alt = this.footAlt ? 1.0 : 0.89;
    const jitter = 0.96 + Math.random() * 0.08;
    if (biome === 'town' || biome === 'ruins') {
      this.tone(180 * alt * jitter, 0.04, 'triangle', 0.03, 0, 95);
      this.noise(0.032, 1650 * alt, 0.022, 0, 2.2);
    } else if (biome === 'forest' || biome === 'countryside') {
      this.noise(0.05, 880 * alt * jitter, 0.03, 0, 1.3);
      this.tone(110 * alt, 0.035, 'sine', 0.02, 0, 70);
    } else {
      this.tone(145 * alt * jitter, 0.042, 'sine', 0.028, 0, 75);
      this.noise(0.045, 1150 * alt, 0.025, 0, 1.4);
    }
  },
  jump() { this.tone(185, 0.12, 'triangle', 0.04, 0, 340); },
  land(biome) {
    const low = biome === 'town' || biome === 'ruins' ? 125 : 88;
    this.tone(low, 0.075, 'sine', 0.04, 0, 48);
    this.noise(0.05, 700, 0.028, 0, 1.2);
  },
  blip(isRelic=false) { this.tone((isRelic ? 540 : 410) + (Math.random() * 50 - 25), 0.035, 'square', 0.015); },
  relic() { [523.25, 659.25, 783.99, 1046.50].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.055, i * 0.07)); },
  questDone() { [440, 554.37, 659.25, 880].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.055, i * 0.075)); },
  door() { this.tone(240, 0.08, 'triangle', 0.04, 0, 170); this.tone(330, 0.1, 'triangle', 0.035, 0.08, 420); },
  chop() { this.noise(0.04, 1400, 0.045, 0, 2.0); this.tone(180, 0.04, 'triangle', 0.03, 0, 110); },
  swordSwing(heavy=false) {
    this.noise(heavy ? 0.14 : 0.09, heavy ? 1550 : 2150, heavy ? 0.055 : 0.042, 0, 1.3);
    this.tone(heavy ? 640 : 880, heavy ? 0.11 : 0.075, 'triangle', heavy ? 0.026 : 0.02, 0.01, heavy ? 260 : 420);
    this.tone(heavy ? 1760 : 2280, 0.055, 'sine', 0.012, 0.015, heavy ? 1120 : 1540);
  },
  kickWhoosh(heavy=false) {
    this.noise(heavy ? 0.13 : 0.085, heavy ? 720 : 980, heavy ? 0.06 : 0.045, 0, 1.1);
    this.tone(heavy ? 150 : 195, heavy ? 0.10 : 0.07, 'sine', heavy ? 0.05 : 0.038, 0.008, 52);
  },
  hitImpact(heavy=false) {
    this.tone(heavy ? 118 : 155, heavy ? 0.11 : 0.075, 'triangle', heavy ? 0.07 : 0.055, 0, 44);
    this.noise(heavy ? 0.09 : 0.06, heavy ? 980 : 1350, heavy ? 0.065 : 0.048, 0, 1.6);
  },
  guardDraw(drawing=true) {
    this.noise(0.07, 2900, 0.024, 0, 2.2);
    this.tone(drawing ? 1180 : 1480, 0.08, 'sine', 0.016, 0, drawing ? 1720 : 980);
  },
  backdash() {
    this.noise(0.14, 1350, 0.048, 0, 1.0);
    this.tone(240, 0.09, 'triangle', 0.032, 0, 130);
  },
  parrySwing() {
    this.noise(0.08, 2800, 0.038, 0, 1.8);
    this.tone(1280, 0.09, 'sine', 0.022, 0, 1980);
  },
  parryPerfect() {
    this.tone(1567.98, 0.22, 'triangle', 0.06, 0, 1520);
    this.tone(2349.32, 0.28, 'sine', 0.045, 0.01, 2280);
    this.noise(0.07, 3600, 0.06, 0, 2.0);
  },
  blockClank() {
    this.tone(360, 0.09, 'triangle', 0.055, 0, 180);
    this.noise(0.07, 1900, 0.055, 0, 1.8);
  },
  sizzle() { this.noise(0.16, 2600, 0.022, 0, 0.8); },
  splash() { this.noise(0.18, 950, 0.04, 0, 1.0); this.tone(280, 0.1, 'sine', 0.03, 0, 140); },
  bite() { this.tone(660, 0.07, 'square', 0.035, 0); this.tone(880, 0.09, 'square', 0.04, 0.08); },
  eat() { this.noise(0.06, 1200, 0.03, 0, 1.5); this.tone(260, 0.07, 'triangle', 0.025, 0.07, 320); },
  drink() { this.tone(320, 0.08, 'sine', 0.03, 0, 440); this.tone(380, 0.08, 'sine', 0.025, 0.1, 490); },
  social() { [392, 493.88, 587.33].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.04, i * 0.06)); },
  guitar() { [261.63, 329.63, 392.00, 523.25, 392.00, 329.63].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.045, i * 0.12)); },
  photo() { this.noise(0.05, 3200, 0.05, 0, 1.2); this.tone(920, 0.06, 'sine', 0.035, 0.02, 520); },
  sleep() { [392, 329.63, 261.63].forEach((f, i) => this.tone(f, 0.28, 'sine', 0.035, i * 0.18)); },
  coin() { this.tone(987.77, 0.07, 'square', 0.03, 0); this.tone(1318.51, 0.14, 'square', 0.03, 0.06); },
  error() { this.tone(180, 0.12, 'sawtooth', 0.03, 0, 120); },
  mapOpen() { this.tone(340, 0.07, 'triangle', 0.03, 0, 480); },
  mapClose() { this.tone(440, 0.07, 'triangle', 0.03, 0, 300); },
  dialogueOpen() { this.tone(330, 0.06, 'triangle', 0.028, 0, 420); },
  portal() { this.tone(320, 0.12, 'triangle', 0.035, 0, 520); this.tone(440, 0.16, 'sine', 0.03, 0.08, 660); },
  warp() { this.tone(392, 0.09, 'sine', 0.035, 0, 587); this.tone(587, 0.14, 'triangle', 0.035, 0.06, 784); },
  ambientTick(dt, biome) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.ambTimer -= dt;
    if (this.ambTimer > 0) return;
    this.ambTimer = 3.2 + Math.random() * 4.5;
    if (Math.random() < 0.45) {
      const f = this.notes[Math.floor(Math.random() * this.notes.length)];
      this.tone(f, 0.48, 'sine', 0.012);
    } else if (biome === 'forest' || biome === 'countryside') {
      const b = 1550 + Math.random() * 450;
      this.tone(b, 0.055, 'sine', 0.008, 0, b * 1.15);
    } else if (biome === 'coast' || biome === 'river') {
      this.noise(0.5, 420, 0.008, 0, 0.8);
    }
  }
};

