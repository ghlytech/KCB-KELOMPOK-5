CREATE DATABASE IF NOT EXISTS ecodetect_db
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

USE ecodetect_db;

CREATE TABLE IF NOT EXISTS sampah (
    id_sampah INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    kode_sampah VARCHAR(30) NOT NULL UNIQUE,
    nama_sampah VARCHAR(100) NOT NULL,
    kategori ENUM('Organik', 'Anorganik', 'B3', 'Residu') NOT NULL,
    ikon VARCHAR(30) NOT NULL DEFAULT 'recycle',
    informasi TEXT NOT NULL,
    cara_pengelolaan JSON NOT NULL,
    dibuat_pada TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS riwayat_deteksi (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    nama_sampah VARCHAR(100) NOT NULL,
    kategori ENUM('Organik', 'Anorganik', 'B3', 'Residu') NOT NULL,
    confidence DECIMAL(6,5) NOT NULL,
    gambar VARCHAR(255) DEFAULT NULL,
    waktu_deteksi DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_waktu_deteksi (waktu_deteksi),
    INDEX idx_kategori (kategori)
) ENGINE=InnoDB;

INSERT INTO sampah
(kode_sampah, nama_sampah, kategori, ikon, informasi, cara_pengelolaan)
VALUES
('plastik', 'Plastik', 'Anorganik', 'recycle',
 'Sampah plastik merupakan jenis sampah anorganik yang membutuhkan waktu lama untuk terurai secara alami. Jika tidak dikelola dengan baik, sampah plastik dapat mencemari lingkungan dan membahayakan makhluk hidup.',
 JSON_ARRAY('Bersihkan dari sisa isi atau kotoran', 'Setorkan ke bank sampah atau tempat daur ulang')),
('kaca', 'Kaca', 'Anorganik', 'recycle',
 'Sampah kaca seperti botol dan pecahan gelas sangat lama terurai, namun dapat didaur ulang berkali-kali tanpa menurunkan kualitasnya. Pecahan kaca juga berbahaya bagi petugas kebersihan.',
 JSON_ARRAY('Bilas botol kaca sebelum disimpan', 'Bungkus pecahan kaca agar tidak melukai petugas')),
('kaleng', 'Kaleng', 'Anorganik', 'recycle',
 'Kaleng terbuat dari logam seperti aluminium atau baja. Logam bernilai tinggi untuk didaur ulang dan menghemat banyak energi dibanding membuatnya dari bahan baku baru.',
 JSON_ARRAY('Kosongkan dan bilas kaleng', 'Setorkan ke bank sampah atau pengepul logam')),
('kertas', 'Kertas & Kardus', 'Anorganik', 'recycle',
 'Kertas dan kardus termasuk sampah anorganik yang mudah didaur ulang selama kering dan tidak terkena minyak. Daur ulang kertas membantu mengurangi penebangan pohon.',
 JSON_ARRAY('Pastikan kertas dalam keadaan kering', 'Pisahkan dari sampah basah')),
('baterai', 'Baterai', 'B3', 'warn',
 'Baterai bekas mengandung logam berat seperti merkuri, kadmium, dan timbal. Jika dibuang sembarangan, zat berbahaya dapat meresap ke tanah dan air.',
 JSON_ARRAY('Jangan campurkan dengan sampah rumah tangga', 'Serahkan ke tempat pengumpulan limbah B3')),
('elektronik', 'Elektronik', 'B3', 'warn',
 'Sampah elektronik mengandung komponen berbahaya dan bahan berharga. Perangkat bekas perlu ditangani khusus agar tidak mencemari lingkungan.',
 JSON_ARRAY('Jangan dibuang ke tempat sampah biasa', 'Serahkan ke fasilitas pengelolaan e-waste')),
('daun', 'Daun', 'Organik', 'leaf',
 'Daun adalah sampah organik yang mudah terurai secara alami dan dapat diolah menjadi kompos untuk menyuburkan tanah.',
 JSON_ARRAY('Kumpulkan sampah daun', 'Olah menjadi kompos atau pupuk')),
('kulit', 'Kulit Buah & Sisa Makanan', 'Organik', 'leaf',
 'Kulit buah dan sisa makanan adalah sampah organik yang cepat membusuk. Bila diolah, sampah ini bermanfaat sebagai kompos atau pakan maggot.',
 JSON_ARRAY('Pisahkan dari sampah anorganik', 'Olah menjadi kompos')),
('telur', 'Cangkang Telur', 'Organik', 'leaf',
 'Cangkang telur termasuk sampah organik yang kaya kalsium. Cangkang yang dihaluskan dapat menjadi tambahan nutrisi untuk tanaman.',
 JSON_ARRAY('Bersihkan sisa telur', 'Hancurkan dan campurkan ke kompos')),
('residu', 'Residu (Styrofoam / Tisu Kotor)', 'Residu', 'warn',
 'Sampah residu merupakan sampah yang sulit didaur ulang melalui proses umum karena terkontaminasi atau berbahan sulit terurai.',
 JSON_ARRAY('Pisahkan dari sampah yang dapat didaur ulang', 'Buang ke tempat sampah residu'))
ON DUPLICATE KEY UPDATE
 nama_sampah=VALUES(nama_sampah),
 kategori=VALUES(kategori),
 ikon=VALUES(ikon),
 informasi=VALUES(informasi),
 cara_pengelolaan=VALUES(cara_pengelolaan);
