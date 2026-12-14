// Catálogo base de equipos (Android, tablets, notebooks y PC; sin Apple) más comunes en Latinoamérica.
// Formato: 'Modelo|alias1|alias2' (los alias son códigos de modelo o nombres alternativos para buscar).
// Las marcas están ordenadas por popularidad en la región. Cada taller puede agregar, editar u ocultar
// modelos desde Configuración → Marcas y modelos; al actualizar CharTech se suman los modelos nuevos
// sin tocar los cambios del taller. Subí CATALOG_VERSION cuando agregues modelos acá.
export const CATALOG_VERSION = 1;

export const TYPES = [
  ['celular', 'Celular'], ['tablet', 'Tablet'], ['notebook', 'Notebook / netbook'], ['pc', 'PC / All in one'], ['otro', 'Otro'],
];

const g = (prefix, list) => list.map((x) => `${prefix}${x}`);

export const CATALOG = {
  celular: {
    Samsung: [
      ...g('Galaxy ', [
        'A01|SM-A015M', 'A01 Core|SM-A013M', 'A02|SM-A022M', 'A02s|SM-A025M', 'A03|SM-A035M', 'A03s|SM-A037M', 'A03 Core|SM-A032M',
        'A04|SM-A045M', 'A04s|SM-A047M', 'A04e|SM-A042M', 'A05|SM-A055M', 'A05s|SM-A057M', 'A06|SM-A065M', 'A06 5G', 'A07', 'A07 5G',
        'A10|SM-A105M', 'A10s|SM-A107M', 'A11|SM-A115M', 'A12|SM-A125M', 'A13|SM-A135M', 'A13 5G', 'A14|SM-A145M', 'A14 5G|SM-A146M',
        'A15|SM-A155M', 'A15 5G|SM-A156M', 'A16|SM-A165M', 'A16 5G|SM-A166M', 'A17', 'A17 5G',
        'A20|SM-A205G', 'A20s|SM-A207M', 'A21s|SM-A217M', 'A22|SM-A225M', 'A22 5G', 'A23|SM-A235M', 'A23 5G', 'A24|SM-A245M', 'A25 5G', 'A26 5G', 'A27 5G',
        'A30|SM-A305G', 'A30s|SM-A307G', 'A31|SM-A315G', 'A32|SM-A325M', 'A32 5G|SM-A326B', 'A33 5G|SM-A336M', 'A34 5G|SM-A346M', 'A35 5G', 'A36 5G', 'A37 5G',
        'A50|SM-A505G', 'A51|SM-A515F', 'A52|SM-A525M', 'A52s 5G', 'A53 5G|SM-A536E', 'A54 5G|SM-A546E', 'A55 5G', 'A56 5G', 'A57 5G',
        'A70|SM-A705M', 'A71|SM-A715F', 'A72|SM-A725M', 'A73 5G', 'A7 2018|SM-A750G', 'A9 2018',
        'J2 Prime|SM-G532M', 'J2 Core|SM-J260M', 'J4|SM-J400M', 'J4+|SM-J415G', 'J4 Core', 'J5 Prime|SM-G570M', 'J6|SM-J600G', 'J6+|SM-J610G',
        'J7 Prime|SM-G610M', 'J7 Neo|SM-J701M', 'J7 Pro|SM-J730G', 'J8|SM-J810M',
        'M12', 'M13', 'M14', 'M15', 'M21', 'M22', 'M23', 'M31', 'M32', 'M33', 'M34', 'M35', 'M52', 'M53', 'M54', 'M55',
        'S8|SM-G950F', 'S8+|SM-G955F', 'S9|SM-G960F', 'S9+|SM-G965F', 'S10e|SM-G970F', 'S10|SM-G973F', 'S10+|SM-G975F', 'S10 Lite',
        'S20|SM-G980F', 'S20+|SM-G985F', 'S20 Ultra|SM-G988B', 'S20 FE|SM-G780F', 'S21|SM-G991B', 'S21+|SM-G996B', 'S21 Ultra|SM-G998B', 'S21 FE|SM-G990E',
        'S22|SM-S901E', 'S22+|SM-S906E', 'S22 Ultra|SM-S908E', 'S23|SM-S911B', 'S23+|SM-S916B', 'S23 Ultra|SM-S918B', 'S23 FE|SM-S711B',
        'S24|SM-S921B', 'S24+|SM-S926B', 'S24 Ultra|SM-S928B', 'S24 FE|SM-S721B', 'S25', 'S25+', 'S25 Ultra', 'S25 Edge', 'S25 FE', 'S26', 'S26+', 'S26 Ultra',
        'Note 8|SM-N950F', 'Note 9|SM-N960F', 'Note 10|SM-N970F', 'Note 10+|SM-N975F', 'Note 10 Lite|SM-N770F', 'Note 20|SM-N980F', 'Note 20 Ultra|SM-N986B',
        'Z Flip3', 'Z Flip4', 'Z Flip5', 'Z Flip6', 'Z Flip7', 'Z Fold3', 'Z Fold4', 'Z Fold5', 'Z Fold6', 'Z Fold7',
        'Xcover 5', 'Xcover 6 Pro', 'Xcover 7',
      ]),
    ],
    Motorola: [
      ...g('Moto ', [
        'E4', 'E4 Plus', 'E5', 'E5 Play', 'E5 Plus', 'E6 Play', 'E6 Plus', 'E6s', 'E6i', 'E7', 'E7 Plus', 'E7 Power', 'E7i Power',
        'E13', 'E14', 'E15', 'E20', 'E22', 'E30', 'E32', 'E40',
        'G4', 'G4 Plus', 'G5', 'G5 Plus', 'G5s', 'G5s Plus', 'G6', 'G6 Play', 'G6 Plus', 'G7', 'G7 Play', 'G7 Plus', 'G7 Power',
        'G8', 'G8 Play', 'G8 Plus', 'G8 Power', 'G8 Power Lite', 'G9 Play', 'G9 Plus', 'G9 Power',
        'G10', 'G20', 'G30', 'G50', 'G60', 'G60s', 'G100', 'G22', 'G31', 'G41', 'G51 5G', 'G52', 'G71 5G', 'G82 5G', 'G200 5G',
        'G13', 'G23', 'G32', 'G42', 'G53 5G', 'G62 5G', 'G72', 'G73 5G', 'G84 5G',
        'G04', 'G04s', 'G14', 'G24', 'G24 Power', 'G34 5G', 'G54 5G', 'G64 5G', 'G85 5G',
        'G05', 'G15', 'G15 Power', 'G35 5G', 'G45 5G', 'G55 5G', 'G75 5G',
        'G06', 'G06 Power', 'G56 5G', 'G86 5G', 'G86 Power', 'G47', 'G67', 'G77', 'G Max', 'G Stylus', 'G Stylus 5G', 'G Power',
        'One', 'One Vision', 'One Action', 'One Hyper', 'One Macro', 'One Zoom', 'One Fusion', 'One Fusion+', 'One 5G',
      ]),
      ...g('Motorola ', [
        'Edge', 'Edge+', 'Edge 20', 'Edge 20 Lite', 'Edge 20 Pro', 'Edge 30', 'Edge 30 Neo', 'Edge 30 Fusion', 'Edge 30 Pro', 'Edge 30 Ultra',
        'Edge 40', 'Edge 40 Neo', 'Edge 40 Pro', 'Edge 50', 'Edge 50 Neo', 'Edge 50 Fusion', 'Edge 50 Pro', 'Edge 50 Ultra',
        'Edge 60', 'Edge 60 Neo', 'Edge 60 Fusion', 'Edge 60 Pro', 'Edge 70',
        'Razr 40', 'Razr 40 Ultra', 'Razr 50', 'Razr 50 Ultra', 'Razr 60', 'Razr 60 Ultra', 'Razr 70',
      ]),
    ],
    Xiaomi: [
      ...g('Redmi ', [
        '7', '7A', '8', '8A', '9', '9A', '9C', '9T', '10', '10A', '10C', '10 5G', '12', '12C', '12 5G', '13', '13C', '13C 5G',
        '14C', '14C 5G', '15', '15C', '15C 5G', 'A1', 'A2', 'A3', 'A3x', 'A5',
        'Note 7', 'Note 8', 'Note 8 Pro', 'Note 8T', 'Note 9', 'Note 9S', 'Note 9 Pro', 'Note 10', 'Note 10S', 'Note 10 Pro', 'Note 10 5G',
        'Note 11', 'Note 11S', 'Note 11 Pro', 'Note 11 Pro+ 5G', 'Note 12', 'Note 12S', 'Note 12 Pro', 'Note 12 Pro 5G', 'Note 12 Pro+ 5G',
        'Note 13', 'Note 13 5G', 'Note 13 Pro', 'Note 13 Pro 5G', 'Note 13 Pro+ 5G', 'Note 14', 'Note 14 5G', 'Note 14 Pro', 'Note 14 Pro 5G', 'Note 14 Pro+ 5G',
        'Note 15', 'Note 15 5G', 'Note 15 Pro', 'Note 15 Pro 5G', 'Note 15 Pro+ 5G',
      ]),
      ...g('POCO ', ['X3 NFC', 'X3 Pro', 'X4 Pro 5G', 'X5 5G', 'X5 Pro 5G', 'X6 5G', 'X6 Pro 5G', 'X7', 'X7 Pro', 'M3', 'M4 Pro', 'M5', 'M6 Pro', 'C40', 'C65', 'C75', 'C85', 'F3', 'F5', 'F6', 'F7']),
      ...g('Xiaomi ', ['Mi 9T', 'Mi 10T', 'Mi 11 Lite', '11 Lite 5G NE', '11T', '12', '12 Lite', '12T', '13', '13 Lite', '13T', '13T Pro', '14', '14T', '14T Pro', '14 Ultra', '15', '15T', '15T Pro']),
    ],
    Honor: ['X5', 'X5 Plus', 'X5b', 'X6', 'X6a', 'X6b', 'X6c', 'X7', 'X7a', 'X7b', 'X7c', 'X8', 'X8a', 'X8b', 'X8c', 'X9a', 'X9b', 'X9c',
      'Magic5 Lite', 'Magic6 Lite', 'Magic7 Lite', '70', '90', '90 Lite', '200', '200 Lite', '200 Pro', '400', '400 Lite', 'Play 9A'],
    TCL: ['20Y', '20E', '20 SE', '20L', '30', '30 SE', '30E', '30+', '40 SE', '40R 5G', '40 NxtPaper', '403', '405', '406', '408', '501', '505', '50 SE', '50 5G', '502', '503', '605'],
    ZTE: ['Blade A3 2020', 'Blade A5 2020', 'Blade A7 2020', 'Blade A31', 'Blade A51', 'Blade A71', 'Blade A31 Plus', 'Blade A52', 'Blade A72', 'Blade A33 Plus', 'Blade A53', 'Blade A73', 'Blade A34', 'Blade A54', 'Blade A35', 'Blade A55', 'Blade A75', 'Blade V30', 'Blade V40', 'Blade V50', 'Blade V60', 'Blade L8', 'Blade L9'],
    Alcatel: ['1', '1S', '1SE', '1V', '1B', '1L', '3', '3L', '3X', '5', '1 2021', '1L Pro', '3H', 'Pixi 4'],
    Nokia: ['1.4', '2.3', '2.4', '3.4', '5.4', '6.1', '7.2', 'C1', 'C2', 'C10', 'C20', 'C21', 'C21 Plus', 'C30', 'C32', 'G10', 'G11', 'G20', 'G21', 'G22', 'G42', 'G60', 'X10', 'X20'],
    Huawei: ['P20 Lite', 'P30', 'P30 Lite', 'P40 Lite', 'P Smart 2019', 'P Smart 2021', 'Y5 2019', 'Y6 2019', 'Y7 2019', 'Y9 2019', 'Y9 Prime 2019', 'Y6p', 'Y7a', 'Y8p', 'Y9a',
      'Mate 20 Lite', 'Mate 20 Pro', 'Nova 5T', 'Nova 7i', 'Nova 8i', 'Nova 9', 'Nova 9 SE', 'Nova 10 SE', 'Nova 11i', 'Nova 12i', 'Nova Y60', 'Nova Y61', 'Nova Y70', 'Nova Y90'],
    OPPO: ['A15', 'A16', 'A17', 'A18', 'A38', 'A54', 'A57', 'A58', 'A60', 'A74', 'A77', 'A78', 'A79', 'A80', 'A98', 'Reno 7', 'Reno 8', 'Reno 10', 'Reno 11', 'Reno 12', 'Reno 12 F', 'Reno 13', 'Reno 14'],
    Realme: ['C11', 'C21Y', 'C25', 'C30', 'C31', 'C33', 'C35', 'C51', 'C53', 'C55', 'C61', 'C63', 'C65', 'C67', 'C71', 'C75', 'Note 50', 'Note 60', '8', '8i', '9', '9i', '10', '11', '12', '12+', '13', '14', 'Narzo 50'],
    Vivo: ['Y01', 'Y02', 'Y03', 'Y04', 'Y11', 'Y15s', 'Y16', 'Y17s', 'Y20', 'Y21', 'Y22', 'Y27', 'Y28', 'Y29', 'Y35', 'Y36', 'V25', 'V27', 'V29', 'V30', 'V40', 'V50'],
    Infinix: ['Hot 10', 'Hot 11', 'Hot 12', 'Hot 20', 'Hot 30', 'Hot 30i', 'Hot 40', 'Hot 40i', 'Hot 50', 'Hot 50i', 'Hot 60', 'Smart 6', 'Smart 7', 'Smart 8', 'Smart 9', 'Note 30', 'Note 40', 'Note 50', 'GT 20 Pro'],
    Tecno: ['Spark 10', 'Spark 10 Pro', 'Spark 20', 'Spark 20C', 'Spark 20 Pro', 'Spark 30', 'Spark 30C', 'Spark Go 2024', 'Camon 20', 'Camon 30', 'Pova 5', 'Pova 6'],
    LG: ['K4', 'K8', 'K10', 'K11', 'K12+', 'K40', 'K40S', 'K41S', 'K42', 'K50', 'K50S', 'K51S', 'K52', 'K61', 'K62', 'Q6', 'Q60', 'G6', 'G7 ThinQ', 'G8 ThinQ', 'Velvet', 'X Power'],
    'Google Pixel': ['6', '6a', '6 Pro', '7', '7a', '7 Pro', '8', '8a', '8 Pro', '9', '9a', '9 Pro', '10'],
    OnePlus: ['Nord N10', 'Nord N20', 'Nord N30', 'Nord CE 3', 'Nord CE 4', '11', '12', '13'],
    Sony: ['Xperia 10 IV', 'Xperia 10 V', 'Xperia 10 VI', 'Xperia 1 V'],
    Positivo: ['Twist 4', 'Twist 4 Pro', 'Twist 5', 'Twist 5 Pro'],
  },
  tablet: {
    Samsung: g('Galaxy Tab ', ['A 7.0|SM-T280', 'A 8.0|SM-T290|SM-T295', 'A 10.1|SM-T510|SM-T515', 'A7|SM-T500|SM-T505', 'A7 Lite|SM-T220|SM-T225', 'A8|SM-X200|SM-X205',
      'A9|SM-X110|SM-X115', 'A9+|SM-X210|SM-X216', 'E 9.6|SM-T560|SM-T561', 'S6 Lite|SM-P610|SM-P615|SM-P620', 'S7 FE', 'S8', 'S9 FE', 'S10 FE', 'Active 3']),
    Lenovo: ['Tab M7', 'Tab M8', 'Tab M9', 'Tab M10', 'Tab M10 Plus', 'Tab M11', 'Tab P11', 'Tab P12', 'Tab E7', 'Tab E10', 'Idea Tab'],
    Xiaomi: ['Redmi Pad', 'Redmi Pad SE', 'Redmi Pad SE 8.7', 'Redmi Pad 2', 'Redmi Pad Pro', 'Pad 5', 'Pad 6', 'Pad 7'],
    Huawei: ['MatePad T10', 'MatePad T10s', 'MediaPad T3', 'MediaPad T5', 'MatePad SE', 'MatePad 11'],
    Motorola: ['Moto Tab G20', 'Moto Tab G62', 'Moto Tab G70', 'Moto Pad 60'],
    Honor: ['Pad X8', 'Pad X8a', 'Pad X9'],
    Alcatel: ['1T 7', '1T 10', '3T 8', 'Joy Tab'],
    TCL: ['Tab 8', 'Tab 10', 'NxtPaper 10s', 'NxtPaper 11'],
    Amazon: ['Fire 7', 'Fire HD 8', 'Fire HD 10'],
  },
  notebook: {
    Lenovo: ['IdeaPad 1', 'IdeaPad 3', 'IdeaPad 5', 'IdeaPad Slim 3', 'IdeaPad Slim 5', 'IdeaPad Flex 5', 'IdeaPad Gaming 3', 'LOQ 15', 'Legion 5', 'Yoga 7', 'V14', 'V15',
      'ThinkPad E14', 'ThinkPad E15', 'ThinkPad T14', 'ThinkPad T480', 'ThinkPad L14', 'ThinkPad X1 Carbon', 'ThinkBook 14', 'ThinkBook 15', '100e', '300e', '500e'],
    HP: ['14 (14-dq / 14-ep)', '15 (15-dw / 15-fd)', '240 G8', '240 G9', '240 G10', '250 G8', '250 G9', '250 G10', '255 G8', '255 G9', 'Pavilion 14', 'Pavilion 15', 'Pavilion x360',
      'Victus 15', 'Victus 16', 'Omen 16', 'ProBook 440', 'ProBook 450', 'EliteBook 840', 'Stream 11', 'Stream 14', 'Chromebook 11', 'Chromebook 14'],
    Dell: ['Inspiron 3501', 'Inspiron 3511', 'Inspiron 3520', 'Inspiron 3530', 'Inspiron 14 5000', 'Inspiron 15 3000', 'Vostro 3400', 'Vostro 3500', 'Vostro 3510', 'Vostro 3520',
      'Latitude 3420', 'Latitude 3520', 'Latitude 5420', 'Latitude 7420', 'G15', 'XPS 13'],
    Asus: ['VivoBook 14', 'VivoBook 15 (X515)', 'VivoBook 15 (X1502)', 'VivoBook Go 14 (E1404)', 'VivoBook Go 15 (E1504)', 'ZenBook 14', 'TUF Gaming F15', 'TUF Gaming A15', 'ROG Strix G15', 'ExpertBook B1', 'X441', 'X543'],
    Acer: ['Aspire 1', 'Aspire 3 (A315)', 'Aspire 5 (A515)', 'Aspire Go 15', 'Aspire Lite', 'Nitro 5 (AN515)', 'Nitro V 15', 'Swift 3', 'Extensa 15', 'TravelMate'],
    Exo: ['Smart', 'Smart Pro', 'XQ', 'Netbook educativa (Conectar Igualdad / Juana Manso)'],
    BGH: ['Positivo BGH', 'Netbook educativa (Conectar Igualdad / Juana Manso)'],
    'Positivo BGH': ['Notebook', 'Netbook educativa (Conectar Igualdad / Juana Manso)'],
    Noblex: ['Notebook', 'Netbook educativa (Conectar Igualdad)'],
    Bangho: ['Max', 'Zero', 'Netbook educativa (Conectar Igualdad / Juana Manso)'],
    Samsung: ['Galaxy Book', 'Galaxy Book2', 'Galaxy Book3', 'Chromebook'],
    MSI: ['Modern 14', 'Modern 15', 'GF63 Thin', 'Katana', 'Cyborg 15'],
    Huawei: ['MateBook D14', 'MateBook D15'],
  },
  pc: {
    'PC armada': ['Escritorio (gabinete)', 'Gamer'],
    HP: ['All-in-One 22', 'All-in-One 24', 'ProDesk', 'EliteDesk', 'Pavilion Desktop'],
    Lenovo: ['IdeaCentre AIO', 'ThinkCentre M70', 'ThinkCentre M90', 'IdeaCentre Desktop'],
    Dell: ['OptiPlex', 'Inspiron All-in-One', 'Vostro Desktop'],
    Exo: ['Desktop', 'All in One'],
    Bangho: ['Desktop', 'All in One'],
    'Positivo BGH': ['Desktop', 'All in One'],
  },
};

// Listas para cargar más rápido (chips de un toque)
export const QUICK = {
  colors: ['Negro', 'Blanco', 'Gris', 'Plateado', 'Azul', 'Celeste', 'Verde', 'Violeta', 'Rosa', 'Rojo', 'Dorado', 'Grafito', 'Menta', 'Lavanda', 'Amarillo', 'Naranja'],
  storage: ['16 GB', '32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB'],
  ram: ['2 GB', '3 GB', '4 GB', '6 GB', '8 GB', '12 GB', '16 GB', '32 GB'],
  accessories: {
    celular: ['Chip', 'Funda', 'Vidrio templado', 'Cargador', 'Cable', 'Memoria SD', 'Caja'],
    tablet: ['Funda', 'Cargador', 'Cable', 'Lápiz', 'Teclado', 'Chip', 'Caja'],
    notebook: ['Cargador', 'Funda / mochila', 'Mouse', 'Pendrive', 'Caja'],
    pc: ['Cable de alimentación', 'Teclado', 'Mouse', 'Monitor', 'Cables de video'],
    otro: ['Cargador', 'Cable', 'Caja'],
  },
  problems: {
    celular: ['No enciende', 'Pantalla rota', 'No da imagen', 'Táctil no responde', 'No carga', 'Pin de carga flojo', 'Batería dura poco', 'Batería hinchada', 'Se mojó',
      'No tiene señal', 'Cámara no funciona', 'No se escucha', 'Micrófono no anda', 'Se reinicia solo', 'Bloqueo de cuenta Google (FRP)', 'Olvidó patrón / PIN', 'Lento / software', 'Tapa trasera rota'],
    tablet: ['No enciende', 'Pantalla rota', 'Táctil no responde', 'No carga', 'Pin de carga flojo', 'Batería dura poco', 'Se mojó', 'Lenta / software', 'Bloqueo de cuenta Google (FRP)'],
    notebook: ['No enciende', 'Pantalla rota', 'No da imagen', 'No carga', 'Teclado no anda', 'Bisagra rota', 'Lenta / formateo', 'Virus', 'Se calienta / limpieza', 'Ventilador ruidoso',
      'Se mojó', 'Disco / SSD', 'Ampliar SSD o RAM', 'Pin de carga', 'Touchpad', 'No anda el WiFi'],
    pc: ['No enciende', 'No da video', 'Lenta / formateo', 'Virus', 'Se calienta / limpieza', 'Fuente', 'Disco / SSD', 'Ampliar SSD o RAM', 'Se reinicia', 'Pantalla azul'],
    otro: ['No enciende', 'No carga', 'Se mojó', 'Revisión general'],
  },
  part_categories: ['Módulo / pantalla', 'Batería', 'Pin / placa de carga', 'Flex', 'Tapa trasera', 'Cámara', 'Vidrio de cámara', 'Parlante / auricular', 'Micrófono', 'Botones',
    'Teclado notebook', 'Bisagra', 'Disco SSD', 'Memoria RAM', 'Cargador notebook', 'Cooler'],
  accessory_categories: ['Funda', 'Vidrio templado', 'Cargador', 'Cable', 'Auriculares', 'Parlante', 'Memoria / pendrive', 'Soporte', 'Smartwatch', 'Mouse / teclado'],
  part_quality: ['Original', 'Service pack', 'OLED', 'Incell', 'TFT', 'AAA', 'Genérico'],
};

// Lista plana para cargar en la base
export function catalogRows() {
  const rows = [];
  for (const [type, brands] of Object.entries(CATALOG)) {
    Object.entries(brands).forEach(([brand, list], bi) => {
      for (const item of list) {
        const [model, ...aliases] = item.split('|');
        rows.push({ type, brand, model, aliases: aliases.join(' '), brand_rank: bi });
      }
    });
  }
  return rows;
}
