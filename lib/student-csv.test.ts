import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseStudentCsv } from './student-csv';

test('imports quoted punctuation and multiline addresses without shifting the class', () => {
  const csv = '\uFEFFnisn;fullname;birth_info;class_name;gender;address\r\n' +
    '001;"Santri ""Uji""";"Jayapura; 1 Juli 2013";7A;L;"Jl. Satu\r\nBlok A"\r\n';
  assert.deepEqual(parseStudentCsv(csv), [{
    nisn: '001', fullname: 'Santri "Uji"', birth_info: 'Jayapura; 1 Juli 2013',
    class_name: '7A', gender: 'L', address: 'Jl. Satu\r\nBlok A',
  }]);
});

test('uses the header delimiter and order for all rows', () => {
  const csv = 'FULLNAME,nisn,birth_info,address,class_name,gender\n' +
    'Siti,002,"Jayapura, 5 Mei 2013",Jl. Merdeka; No. 1,7B,P';
  assert.deepEqual(parseStudentCsv(csv), [{
    nisn: '002', fullname: 'Siti', birth_info: 'Jayapura, 5 Mei 2013',
    class_name: '7B', gender: 'P', address: 'Jl. Merdeka; No. 1',
  }]);
});

test('rejects unclosed quotes and malformed rows before import', () => {
  const header = 'nisn;fullname;birth_info;class_name;gender;address\n';
  assert.throws(() => parseStudentCsv(header + '001;"Nama'), /belum ditutup/);
  assert.throws(() => parseStudentCsv(header + '001;Nama;;;L'), /Jumlah kolom/);
  assert.throws(() => parseStudentCsv(header + ' ;Nama;;7A;L;'), /NISN dan nama/);
});
