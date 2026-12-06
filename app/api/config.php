<?php
date_default_timezone_set("Asia/Makassar");

header("Content-Type: application/json; charset=UTF-8");
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type");

if ($_SERVER["REQUEST_METHOD"] === "OPTIONS") {
    http_response_code(200);
    exit;
}

$host = getenv("ECODETECT_DB_HOST") ?: "localhost";
$dbname = getenv("ECODETECT_DB_NAME") ?: "ecodetect_db";
$username = getenv("ECODETECT_DB_USER") ?: "root";
$password = getenv("ECODETECT_DB_PASS") ?: "";

$pdo = null;
$dbDriver = "mysql";

try {
    $pdo = new PDO(
        "mysql:host=$host;dbname=$dbname;charset=utf8mb4",
        $username,
        $password,
        [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_TIMEOUT => 2
        ]
    );
} catch (PDOException $mysqlError) {
    // Fallback ke SQLite lokal jika MySQL tidak tersedia/belum berjalan
    try {
        $dbDir = __DIR__ . "/../database";
        if (!is_dir($dbDir)) {
            mkdir($dbDir, 0755, true);
        }

        $sqlitePath = $dbDir . "/ecodetect.sqlite";
        $pdo = new PDO(
            "sqlite:" . $sqlitePath,
            null,
            null,
            [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC
            ]
        );

        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS riwayat_deteksi (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                nama_sampah TEXT NOT NULL,
                kategori TEXT NOT NULL CHECK (kategori IN ('Organik', 'Anorganik', 'B3', 'Residu')),
                confidence REAL NOT NULL,
                gambar TEXT DEFAULT NULL,
                waktu_deteksi DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )"
        );

        $dbDriver = "sqlite";
    } catch (PDOException $sqliteError) {
        http_response_code(500);
        echo json_encode([
            "success" => false,
            "data" => ["message" => "Koneksi database gagal"]
        ]);
        exit;
    }
}
