const STUDENT_COLUMNS = [
  'nisn', 'fullname', 'birth_info', 'class_name', 'gender', 'address',
] as const;

type StudentCsvRecord = Record<(typeof STUDENT_COLUMNS)[number], string>;

function parseRows(text: string, separator: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let field: 'plain' | 'quoted' | 'closed' = 'plain';

  const finishField = () => {
    row.push(value.trim());
    value = '';
    field = 'plain';
  };
  const finishRow = () => {
    finishField();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (field === 'quoted') {
      if (char !== '"') {
        value += char;
      } else if (text[index + 1] === '"') {
        value += '"';
        index++;
      } else {
        field = 'closed';
      }
    } else if (char === separator) {
      finishField();
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index++;
      finishRow();
    } else if (char === '"' && field === 'plain' && value.trim() === '') {
      value = '';
      field = 'quoted';
    } else if (char === '"' || (field === 'closed' && char.trim())) {
      throw new Error('Tanda kutip pada file CSV tidak valid.');
    } else {
      value += char;
    }
  }

  if (field === 'quoted') throw new Error('Ada tanda kutip yang belum ditutup di file CSV.');
  finishRow();
  return rows;
}

export function parseStudentCsv(input: string): StudentCsvRecord[] {
  const text = input.replace(/^\uFEFF/, '').trim();
  const header = text.split(/\r\n|\n|\r/, 1)[0];
  const separator = header.includes(';') ? ';' : ',';
  const [columns, ...rows] = parseRows(text, separator);

  if (!columns) throw new Error('File CSV kosong.');
  const normalized = columns.map(column => column.toLowerCase());
  const indexes = STUDENT_COLUMNS.map(column => normalized.indexOf(column));
  if (indexes.includes(-1) || new Set(normalized).size !== normalized.length) {
    throw new Error('Judul kolom CSV tidak sesuai. Gunakan Template CSV Data Santri.');
  }
  if (!rows.length) throw new Error('File CSV belum berisi data santri.');

  return rows.map((row, index) => {
    if (row.length !== columns.length) {
      throw new Error(`Jumlah kolom pada data santri ke-${index + 1} tidak sesuai dengan judul kolom.`);
    }
    const [nisn, fullname, birth_info, class_name, gender, address] = indexes.map(column => row[column]);
    if (!nisn || !fullname) throw new Error(`NISN dan nama pada data santri ke-${index + 1} wajib diisi.`);
    return { nisn, fullname, birth_info, class_name, gender, address };
  });
}
