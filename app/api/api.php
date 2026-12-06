<?php
require_once "config.php";

$method = $_SERVER["REQUEST_METHOD"];
$action = $_GET["action"] ?? "";

function response($success, $data = [], $status = 200) {
    http_response_code($status);
    echo json_encode([
        "success" => $success,
        "data" => $data
    ]);
    exit;
}

function formatImagePath($filename) {
    if (!$filename) {
        return null;
    }
    if (strpos($filename, "uploads/") === 0 || strpos($filename, "data:") === 0) {
        return $filename;
    }
    return "uploads/" . basename($filename);
}

if ($method === "GET" && $action === "history") {
    $stmt = $pdo->query(
        "SELECT id, nama_sampah, kategori, confidence, gambar, waktu_deteksi
         FROM riwayat_deteksi
         ORDER BY id DESC"
    );
    $rows = $stmt->fetchAll();

    foreach ($rows as &$row) {
        $row["id"] = (int) $row["id"];
        $row["confidence"] = (float) $row["confidence"];
        $row["gambar"] = formatImagePath($row["gambar"] ?? null);
    }

    response(true, $rows);
}

if ($method === "POST" && $action === "detect") {
    $input = json_decode(file_get_contents("php://input"), true);

    if (!is_array($input)) {
        response(false, ["message" => "Payload JSON tidak valid"], 400);
    }

    $name = trim($input["nama_sampah"] ?? "");
    $category = trim($input["kategori"] ?? "");
    $confidence = floatval($input["confidence"] ?? 0);
    $imageData = $input["gambar"] ?? "";

    $allowed = ["Organik", "Anorganik", "B3", "Residu"];

    if ($name === "" || !in_array($category, $allowed, true)) {
        response(false, ["message" => "Data deteksi tidak valid"], 400);
    }

    if ($confidence < 0 || $confidence > 1) {
        response(false, ["message" => "Confidence tidak valid"], 400);
    }

    $filename = null;

    if ($imageData !== "") {
        if (!preg_match('/^data:image\/(jpeg|png|webp);base64,/', $imageData, $matches)) {
            response(false, ["message" => "Format gambar tidak didukung"], 400);
        }

        $extension = $matches[1] === "jpeg" ? "jpg" : $matches[1];
        $base64 = substr($imageData, strpos($imageData, ",") + 1);
        $binary = base64_decode($base64, true);

        if ($binary === false || strlen($binary) > 5 * 1024 * 1024) {
            response(false, ["message" => "Gambar tidak valid atau terlalu besar"], 400);
        }

        $imageInfo = getimagesizefromstring($binary);
        if ($imageInfo === false) {
            response(false, ["message" => "File bukan gambar yang valid"], 400);
        }

        $uploadDir = __DIR__ . "/../uploads";
        if (!is_dir($uploadDir)) {
            mkdir($uploadDir, 0755, true);
        }

        $filename = bin2hex(random_bytes(16)) . "." . $extension;
        file_put_contents($uploadDir . "/" . $filename, $binary);
    }

    $waktuDeteksi = date("Y-m-d H:i:s");

    $stmt = $pdo->prepare(
        "INSERT INTO riwayat_deteksi
        (nama_sampah, kategori, confidence, gambar, waktu_deteksi)
        VALUES (?, ?, ?, ?, ?)"
    );

    $stmt->execute([
        $name,
        $category,
        $confidence,
        $filename,
        $waktuDeteksi
    ]);

    response(true, [
        "id" => (int) $pdo->lastInsertId(),
        "nama_sampah" => $name,
        "kategori" => $category,
        "confidence" => $confidence,
        "gambar" => formatImagePath($filename),
        "waktu_deteksi" => $waktuDeteksi,
        "message" => "Hasil deteksi berhasil disimpan"
    ]);
}

if ($method === "DELETE" && $action === "history") {
    $id = intval($_GET["id"] ?? 0);

    if ($id <= 0) {
        response(false, ["message" => "ID tidak valid"], 400);
    }

    $stmt = $pdo->prepare(
        "SELECT gambar FROM riwayat_deteksi WHERE id = ?"
    );
    $stmt->execute([$id]);
    $record = $stmt->fetch();

    if (!$record) {
        response(false, ["message" => "Data tidak ditemukan"], 404);
    }

    $delete = $pdo->prepare(
        "DELETE FROM riwayat_deteksi WHERE id = ?"
    );
    $delete->execute([$id]);

    if (!empty($record["gambar"])) {
        $path = __DIR__ . "/../uploads/" . basename($record["gambar"]);
        if (is_file($path)) {
            unlink($path);
        }
    }

    response(true, ["message" => "Riwayat berhasil dihapus"]);
}

response(false, ["message" => "Endpoint tidak ditemukan"], 404);
