/* =====================================================
   ECODETECT - CAMERA + DEVICE GALLERY + CNN + MYSQL
===================================================== */

const API_URL = "api/api.php";
const MODEL_URL = "model/ecodetect.onnx?v=9";
const LABELS_URL = "model/labels.json?v=9";

const CONFIG = {
    IMAGE_SIZE: 224,
    MIN_CONFIDENCE: 0.55,
    LIVE_SCAN_MS: 1100,
    MIN_PROCESS_MS: 1000
};

const CATEGORY_MAP = {
    organik: ["Sampah Organik", "Organik", "organik"],
    anorganik: ["Sampah Anorganik", "Anorganik", "anorganik"],
    b3: ["Sampah B3", "B3", "b3"],
    residu: ["Sampah Residu", "Residu", "residu"],
    bukan_sampah: ["Bukan Sampah", "Bukan Sampah", "bukan_sampah"]
};

const WASTE = {
    organik: {
        icon: "leaf",
        info: "Sampah organik berasal dari bahan alami seperti sisa makanan, kulit buah, dan dedaunan yang mudah terurai secara alami.",
        how: ["Pisahkan dari sampah anorganik dan B3", "Olah menjadi kompos atau pupuk organik"]
    },
    anorganik: {
        icon: "recycle",
        info: "Sampah anorganik seperti plastik, kaca, kaleng/logam, dan kertas membutuhkan waktu lama untuk terurai namun dapat didaur ulang.",
        how: ["Bersihkan dan keringkan sampah terlebih dahulu", "Setorkan ke bank sampah atau tempat daur ulang"]
    },
    b3: {
        icon: "warn",
        info: "Sampah B3 (Bahan Berbahaya dan Beracun) seperti baterai dan perangkat elektronik mengandung zat berbahaya yang dapat mencemari lingkungan.",
        how: ["Jangan campurkan dengan sampah rumah tangga", "Serahkan ke tempat pengumpulan limbah B3 / e-waste"]
    },
    residu: {
        icon: "warn",
        info: "Sampah residu seperti styrofoam, tisu kotor, dan popok merupakan sampah yang sulit didaur ulang melalui proses umum.",
        how: ["Pisahkan dari sampah yang dapat didaur ulang", "Buang ke tempat sampah residu"]
    }
};


// ================= UTILITAS =================

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const BULAN = [
    "Januari", "Februari", "Maret", "April",
    "Mei", "Juni", "Juli", "Agustus",
    "September", "Oktober", "November", "Desember"
];

const pct = value =>
    (Number(value) * 100).toFixed(1).replace(".", ",") + "%";

function fmtDate(value) {
    if (!value) return "-";
    const normalized = typeof value === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(value)
        ? value.replace(" ", "T")
        : value;
    const date = new Date(normalized);

    if (Number.isNaN(date.getTime())) return "-";

    return `${date.getDate()} ${BULAN[date.getMonth()]} ${date.getFullYear()} · ${String(date.getHours()).padStart(2, "0")}.${String(date.getMinutes()).padStart(2, "0")}`;
}

let toastTimer;

function toast(message) {
    const element = $("#toast");

    if (!element) {
        alert(message);
        return;
    }

    element.textContent = message;
    element.classList.add("on");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        element.classList.remove("on");
    }, 2800);
}


// ================= API / MYSQL =================

async function apiRequest(url, options = {}) {
    const response = await fetch(url, options);

    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error("Respons server bukan JSON. Periksa server/API.");
    }

    if (!response.ok || !result.success) {
        throw new Error(
            result.data?.message ||
            result.message ||
            `API error (${response.status})`
        );
    }

    return result.data;
}


// ================= MODEL CNN =================

/* ================= MODEL CNN ONNX ================= */

let model = null;
let labels = [];
let modelState = "idle";
let modelPromise = null;

async function loadModel() {
    if (model) return model;
    if (modelPromise) return modelPromise;

    modelState = "loading";

    const status = $("#status");
    if (status) status.textContent = "Memuat model JST (CNN)...";

    modelPromise = (async () => {
        if (!window.ort) {
            throw new Error("ONNX Runtime belum dimuat.");
        }

        const [loadedModel, loadedLabels] = await Promise.all([
            ort.InferenceSession.create(MODEL_URL),
            fetch(LABELS_URL, { cache: "no-store" }).then(response => {
                if (!response.ok) {
                    throw new Error("labels.json tidak ditemukan.");
                }
                return response.json();
            })
        ]);

        model = loadedModel;

        labels = Array.isArray(loadedLabels)
            ? loadedLabels
            : loadedLabels.labels;

        if (!Array.isArray(labels) || labels.length < 2) {
            throw new Error("Labels harus berisi minimal 2 kelas sampah.");
        }

        if (model.outputNames.length < 1) {
            throw new Error("Output model ONNX tidak ditemukan.");
        }

        modelState = "ready";

        if (status) status.textContent = "Model JST (CNN) siap digunakan.";

        const detectButton = $("#detectBtn");
        if (detectButton) detectButton.disabled = false;

        console.log("ONNX berhasil dimuat:", labels);

        return model;

    })().catch(error => {
        modelState = "failed";
        modelPromise = null;

        console.error("Gagal memuat ONNX:", error);

        if (status) {
            status.textContent = "Model gagal dimuat: " + error.message;
        }

        throw error;
    });

    return modelPromise;
}


// PREPROCESSING GAMBAR RGB 160x160 (CENTER CROP PERSEGI)
function preprocessImage(image) {
    const canvas = document.createElement("canvas");

    canvas.width = CONFIG.IMAGE_SIZE;
    canvas.height = CONFIG.IMAGE_SIZE;

    const ctx = canvas.getContext("2d", {
        willReadFrequently: true
    });

    const [srcW, srcH] = srcSize(image);
    const side = Math.min(srcW, srcH);
    const sx = Math.max(0, (srcW - side) / 2);
    const sy = Math.max(0, (srcH - side) / 2);

    ctx.drawImage(
        image,
        sx,
        sy,
        side,
        side,
        0,
        0,
        CONFIG.IMAGE_SIZE,
        CONFIG.IMAGE_SIZE
    );

    const pixels = ctx.getImageData(
        0,
        0,
        CONFIG.IMAGE_SIZE,
        CONFIG.IMAGE_SIZE
    ).data;

    const inputData = new Float32Array(
        CONFIG.IMAGE_SIZE * CONFIG.IMAGE_SIZE * 3
    );

    for (let i = 0, j = 0; i < pixels.length; i += 4) {
        inputData[j++] = pixels[i];
        inputData[j++] = pixels[i + 1];
        inputData[j++] = pixels[i + 2];
    }

    return new ort.Tensor(
        "float32",
        inputData,
        [1, CONFIG.IMAGE_SIZE, CONFIG.IMAGE_SIZE, 3]
    );
}


// PREDIKSI CNN ONNX
async function classifyImage(image) {
    if (!model) await loadModel();

    const input = preprocessImage(image);

    try {
        const feeds = {
            [model.inputNames[0]]: input
        };

        const output = await model.run(feeds);

        const prediction = output[model.outputNames[0]];
        const probabilities = prediction.data;
console.log("HASIL PREDIKSI CNN:");
console.table(
    labels.map((label, i) => ({
        kelas: label,
        confidence: Number(probabilities[i].toFixed(5))
    })).sort((a, b) => b.confidence - a.confidence)
);

console.table(
    labels.map((label, i) => ({
        kelas: label,
        confidence: Number(probabilities[i].toFixed(5))
    })).sort((a, b) => b.confidence - a.confidence).slice(0, 5)
);

        let bestIndex = 0;

        for (let i = 1; i < probabilities.length; i++) {
            if (probabilities[i] > probabilities[bestIndex]) {
                bestIndex = i;
            }
        }

        const className = String(labels[bestIndex])
            .toLowerCase()
            .trim();

        const mapped = CATEGORY_MAP[className];

        if (!mapped) {
            throw new Error(
                "Kelas model belum dipetakan: " + className
            );
        }

        return {
            className,
            nama: mapped[0],
            kategori: mapped[1],
            key: mapped[2],
            confidence: probabilities[bestIndex],
            engine: "onnx"
        };

    } finally {
        // Input tensor tidak digunakan lagi setelah prediksi.
    }
}



// ================= NAVIGASI =================

const TABS = ["home", "history", "about"];
let stack = ["splash"];

function show(name) {
    const current = $(".screen.active");
    const next = $("#" + name);

    if (!next || current === next) return;

    if (current) {
        current.classList.add("leaving");
        current.classList.remove("active");

        setTimeout(() => {
            current.classList.remove("leaving");
        }, 300);
    }

    next.classList.add("active");

    const nav = $("#nav");

    if (nav) {
        nav.classList.toggle("hide", !TABS.includes(name));

        $$("#nav button").forEach(button => {
            button.classList.toggle(
                "on",
                button.dataset.tab === name
            );
        });
    }

    if (current?.id === "camera" && name !== "camera") {
        stopCamera();
    }

    if (name === "history") {
        loadHistory();
    }
}


function go(name) {
    if (TABS.includes(name) || name === "splash") {
        stack = [name];
    } else {
        stack.push(name);
    }

    show(name);
}


function back() {
    if (stack.length > 1) {
        stack.pop();
    } else {
        stack = ["home"];
    }

    let target = stack[stack.length - 1];

    if (target === "proc" || target === "result") {
        stack = ["home"];
        target = "home";
    }

    show(target);
}


$$("[data-back]").forEach(button => {
    button.addEventListener("click", () => {
        if ($("#proc")?.classList.contains("active")) {
            cancelProc = true;
        }

        back();
    });
});


$$("#nav button").forEach(button => {
    button.addEventListener("click", () => {
        go(button.dataset.tab);
    });
});


$$("[data-go]").forEach(button => {
    button.addEventListener("click", () => {
        go(button.dataset.go);
    });
});


// ================= SPLASH SCREEN =================

(function initSplash() {
    const title = $("#spTitle");

    if (title && !title.children.length) {
        "ECODETECT".split("").forEach((character, index) => {
            const span = document.createElement("span");

            span.textContent = character;

            span.style.animationDelay =
                (0.75 + index * 0.07) + "s";

            title.appendChild(span);
        });
    }

    const bits = $("#bits");

    if (bits && !bits.children.length) {
        const colors = [
            "#7bd34a",
            "#4caf50",
            "#17a05a",
            "#a7e3b8"
        ];

        for (let i = 0; i < 16; i++) {
            const bit = document.createElement("b");

            bit.style.left = (6 + Math.random() * 88) + "%";
            bit.style.background = colors[i % colors.length];

            bit.style.setProperty(
                "--dx",
                (Math.random() * 80 - 40) + "px"
            );

            bit.style.animationDuration =
                (6 + Math.random() * 5) + "s";

            bit.style.animationDelay =
                (1 + Math.random() * 6) + "s";

            bit.style.width = bit.style.height =
                (8 + Math.random() * 9) + "px";

            bits.appendChild(bit);
        }
    }

    $("#goStart")?.addEventListener("click", () => {
        stack = ["home"];
        show("home");
        loadModel().catch(() => {});
    });
})();


setInterval(() => {
    const dots = $("#dots");

    if (dots) {
        dots.textContent = ".".repeat(
            1 + (Date.now() / 350 | 0) % 5
        );
    }
}, 350);


// ================= KAMERA =================

let stream = null;
let facing = "environment";
let liveOn = false;
let scanBusy = false;
let cancelProc = false;

const vf = $("#vf");
const video = $("#video");
const hint = $("#hint");

const HINT_DEFAULT = "Arahkan kamera ke sampah";


function setHint(message, hit = false) {
    if (hint) hint.textContent = message;
    vf?.classList.toggle("hit", !!hit);
}


async function startCamera() {
    stopCamera();
    setHint(HINT_DEFAULT);

    try {
        if (!navigator.mediaDevices?.getUserMedia) {
            throw new Error("Akses kamera tidak tersedia. Jalankan dari localhost/HTTPS.");
        }

        stream = await navigator.mediaDevices.getUserMedia({
            video: {
                facingMode: { ideal: facing },
                width: { ideal: 1280 },
                height: { ideal: 960 }
            },
            audio: false
        });

        video.srcObject = stream;

        await new Promise(resolve => {
            if (video.readyState >= 2) {
                resolve();
            } else {
                video.onloadedmetadata = resolve;
            }
        });

        await video.play();

        vf?.classList.add("live");

        if ($("#scanline")) {
            $("#scanline").hidden = false;
        }

        liveOn = true;

        loadModel().catch(() => {});
        liveLoop();

    } catch (error) {
        console.error("Kamera error:", error);

        stopCamera();
        setHint("Kamera tidak dapat dibuka");

        toast("Kamera gagal: " + error.message);
    }
}


function stopCamera() {
    liveOn = false;

    if (stream) {
        stream.getTracks().forEach(track => track.stop());
        stream = null;
    }

    if (video) {
        video.srcObject = null;
    }

    vf?.classList.remove("live", "hit");

    if ($("#scanline")) {
        $("#scanline").hidden = true;
    }
}


function srcSize(source) {
    return [
        source.videoWidth || source.naturalWidth || source.width,
        source.videoHeight || source.naturalHeight || source.height
    ];
}


async function liveLoop() {
    loadModel().catch(() => {});

    while (liveOn) {
        await sleep(CONFIG.LIVE_SCAN_MS);

        if (!liveOn) break;

        if (modelState !== "ready") {
            setHint("Memuat model CNN...", false);
            continue;
        }

        if (video.readyState < 2 || scanBusy) continue;

        scanBusy = true;

        try {
            const result = await classifyImage(video);

            if (!liveOn) break;

            if (result.className === "bukan_sampah") {
                setHint(HINT_DEFAULT, false);
            } else if (result.confidence >= CONFIG.MIN_CONFIDENCE) {
                setHint(
                    `${result.nama} · ${result.kategori} · ${Math.round(result.confidence * 100)}%`,
                    true
                );
            } else {
                setHint("Objek belum dikenali dengan yakin", false);
            }

        } catch (error) {
            console.error("Live scan error:", error);
            setHint(HINT_DEFAULT, false);

        } finally {
            scanBusy = false;
        }
    }

    scanBusy = false;
}


function snapVideo() {
    const [width, height] = srcSize(video);

    if (!width || !height) {
        throw new Error("Video kamera belum siap.");
    }

    const scale = Math.min(1, 960 / Math.max(width, height));

    const canvas = document.createElement("canvas");

    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);

    canvas.getContext("2d").drawImage(
        video,
        0,
        0,
        canvas.width,
        canvas.height
    );

    return canvas.toDataURL("image/jpeg", 0.88);
}


// BUKA KAMERA
$("#openCam")?.addEventListener("click", () => {
    go("camera");
    startCamera();
});


// GANTI KAMERA DEPAN / BELAKANG
$("#flip")?.addEventListener("click", () => {
    facing = facing === "environment"
        ? "user"
        : "environment";

    if (stream) {
        startCamera();
    } else {
        toast("Kamera belum aktif.");
    }
});


// AMBIL FOTO DARI KAMERA
$("#shutter")?.addEventListener("click", () => {
    if (liveOn && video.readyState >= 2) {
        try {
            const imageData = snapVideo();

            stopCamera();
            process(imageData);

        } catch (error) {
            toast(error.message);
        }
    } else {
        toast("Kamera belum aktif. Tekan Buka Kamera terlebih dahulu.");
    }
});


// ================= GALERI PERANGKAT =================

// Semua tombol galeri membuka file picker laptop/HP
function openDeviceGallery() {
    const input = $("#fileGallery");

    if (input) {
        input.click();
    }
}

$("#openGal")?.addEventListener("click", openDeviceGallery);
$("#camGal")?.addEventListener("click", openDeviceGallery);
$("#addDev")?.addEventListener("click", openDeviceGallery);
$("#pickPhoto")?.addEventListener("click", openDeviceGallery);


// UBAH FILE GAMBAR MENJADI DATA URL
async function fileToDataURL(file) {
    let bitmap;

    try {
        bitmap = await createImageBitmap(file, {
            imageOrientation: "from-image"
        });

    } catch {
        bitmap = await new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const image = new Image();

            image.onload = () => {
                URL.revokeObjectURL(url);
                resolve(image);
            };

            image.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error("Foto gagal dibuka"));
            };

            image.src = url;
        });
    }

    const width = bitmap.width || bitmap.naturalWidth;
    const height = bitmap.height || bitmap.naturalHeight;

    const scale = Math.min(1, 960 / Math.max(width, height));

    const canvas = document.createElement("canvas");

    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);

    canvas.getContext("2d").drawImage(
        bitmap,
        0,
        0,
        canvas.width,
        canvas.height
    );

    if (bitmap.close) bitmap.close();

    return canvas.toDataURL("image/jpeg", 0.88);
}


// PILIH FOTO DARI GALERI LAPTOP/HP
$("#fileGallery")?.addEventListener("change", async event => {
    const file = event.target.files?.[0];

    event.target.value = "";

    if (!file) return;

    if (!file.type.startsWith("image/")) {
        toast("Pilih file gambar yang valid.");
        return;
    }

    if (file.size > 5 * 1024 * 1024) {
        toast("Ukuran gambar maksimal 5 MB.");
        return;
    }

    try {
        const imageData = await fileToDataURL(file);

        stopCamera();
        process(imageData);

    } catch (error) {
        console.error(error);
        toast("Foto tidak dapat dibuka.");
    }
});


// INPUT FOTO DARI CAPTURE
$("#fileCapture")?.addEventListener("change", async event => {
    const file = event.target.files?.[0];

    event.target.value = "";

    if (!file) return;

    try {
        stopCamera();
        process(await fileToDataURL(file));

    } catch (error) {
        console.error(error);
        toast("Foto tidak dapat dibuka.");
    }
});


// ================= PROSES DETEKSI =================

async function process(dataUrl) {
    cancelProc = false;

    stack.push("proc");

    $("#procImg").src = dataUrl;
    show("proc");

    const image = new Image();
    image.src = dataUrl;

    try {
        await image.decode();
    } catch (error) {
        toast("Gambar tidak dapat diproses.");
        return;
    }

    const startTime = Date.now();

    try {
        await loadModel();

        const result = await classifyImage(image);

        const remaining =
            CONFIG.MIN_PROCESS_MS - (Date.now() - startTime);

        if (remaining > 0) {
            await sleep(remaining);
        }

        if (cancelProc) return;

        if (result.className === "bukan_sampah" || result.confidence < CONFIG.MIN_CONFIDENCE) {
            showUncertainResult(dataUrl, result);
            return;
        }

        showResult(result, dataUrl);

        // Hasil tetap ditampilkan meskipun gagal disimpan ke database
        try {
            await saveDetection(result, dataUrl);

        } catch (saveError) {
            console.warn(
                "Deteksi berhasil tetapi gagal disimpan:",
                saveError
            );

            toast("Deteksi berhasil, tetapi riwayat gagal disimpan.");
        }

    } catch (error) {
        console.error(error);

        toast("Deteksi gagal: " + error.message);

        if (!cancelProc) {
            stack = ["home"];
            show("home");
        }
    }
}


// HASIL TIDAK YAKIN
function showUncertainResult(src, result) {
    $("#resImg").src = src;
    $("#resName").textContent = "Objek Belum Dikenali";

    if ($("#resType")) {
        $("#resType").textContent = "Perlu pemeriksaan ulang";
    }

    const pill = $("#resPill");

    pill.textContent = "Keyakinan rendah";
    pill.className = "pill";

    $("#resInfo").textContent =
        "Model belum memiliki keyakinan yang cukup untuk menentukan jenis sampah. Coba ambil foto ulang dengan pencahayaan lebih baik.";

    $("#resIcon").innerHTML = '<use href="#i-warn"/>';

    $("#resHow").innerHTML = [
        "Pastikan objek terlihat jelas",
        "Gunakan latar belakang yang tidak ramai",
        "Ambil foto dari jarak yang sesuai"
    ].map(item =>
        `<li><svg><use href="#i-check"/></svg>${item}</li>`
    ).join("");

    const note = $("#resNote");

    note.hidden = false;
    note.textContent = "Tingkat keyakinan model: " + pct(result.confidence);

    $("#result").scrollTop = 0;

    stack = ["home", "result"];
    show("result");
}


// HASIL DETEKSI
function showResult(result, src) {
    const waste = WASTE[result.key];

    if (!waste) {
        throw new Error("Informasi kategori sampah tidak ditemukan.");
    }

    $("#resImg").src = src;
    $("#resName").textContent = result.nama;

    if ($("#resType")) {
        $("#resType").textContent = result.kategori;
    }

    const pill = $("#resPill");

    pill.textContent = result.kategori;

    pill.className = "pill" +
        (result.kategori === "B3"
            ? " b3"
            : result.kategori === "Organik"
                ? " org"
                : result.kategori === "Residu"
                    ? " residu"
                    : "");

    $("#resIcon").innerHTML =
        `<use href="#i-${waste.icon}"/>`;

    $("#resInfo").textContent = waste.info;

    $("#resHow").innerHTML = waste.how.map(item =>
        `<li><svg><use href="#i-check"/></svg>${item}</li>`
    ).join("");

    const note = $("#resNote");

    note.hidden = false;

    note.textContent =
        `Model JST (CNN) · Tingkat keyakinan ${pct(result.confidence)}`;

    $("#result").scrollTop = 0;

    stack = ["home", "result"];
    show("result");
}


$("#resBack")?.addEventListener("click", () => {
    stack = ["home"];
    show("home");
});


// ================= SIMPAN KE MYSQL =================

async function saveDetection(result, imageData) {
    const response = await apiRequest(
        API_URL + "?action=detect",
        {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                nama_sampah: result.nama,
                kategori: result.kategori,
                confidence: result.confidence,
                gambar: imageData
            })
        }
    );

    await loadHistory();

    const status = $("#status");

    if (status) {
        status.textContent = "Deteksi selesai dan berhasil disimpan.";
    }

    return response;
}


// ================= RIWAYAT =================

async function loadHistory() {
    const container = $("#histList");

    if (!container) return;

    container.innerHTML =
        '<div class="empty">Memuat riwayat deteksi...</div>';

    try {
        const history = await apiRequest(
            API_URL + "?action=history"
        );

        renderHistory(history);

    } catch (error) {
        console.error(error);

        container.innerHTML =
            '<div class="empty"><b>Riwayat tidak tersedia</b>' +
            'Gagal memuat data dari server.</div>';
    }
}


function renderHistory(history) {
    const container = $("#histList");

    if (!container) return;

    container.replaceChildren();

    if (!Array.isArray(history) || history.length === 0) {
        container.innerHTML =
            '<div class="empty"><b>Belum ada riwayat</b>' +
            'Hasil deteksi akan muncul di sini setelah Anda memindai sampah.</div>';

        return;
    }

    history.forEach((item, index) => {
        const row = document.createElement("div");

        row.className = "hi";
        row.style.animationDelay =
            Math.min(index, 8) * 0.05 + "s";

        const image = document.createElement("img");

        const imgPath = item.gambar || "";
        image.src = imgPath
            ? (imgPath.startsWith("uploads/") || imgPath.startsWith("data:")
                ? imgPath
                : "uploads/" + imgPath)
            : "";
        image.alt = item.nama_sampah || "Sampah";

        const info = document.createElement("div");

        info.className = "t";

        const name = document.createElement("b");

        name.textContent = item.nama_sampah || "Sampah";

        const category = document.createElement("span");

        category.textContent =
            (item.kategori || "-") + " · " +
            pct(item.confidence || 0);

        const date = document.createElement("span");

        date.textContent = fmtDate(item.waktu_deteksi);

        info.append(name, category, date);

        const remove = document.createElement("button");

        remove.className = "del";
        remove.setAttribute("aria-label", "Hapus riwayat");

        remove.innerHTML =
            '<svg><use href="#i-trash"/></svg>';

        remove.addEventListener("click", () => {
            deleteHistory(item.id);
        });

        row.append(image, info, remove);
        container.appendChild(row);
    });
}


async function deleteHistory(id) {
    if (!confirm("Hapus riwayat deteksi ini?")) return;

    try {
        await apiRequest(
            API_URL + "?action=history&id=" +
            encodeURIComponent(id),
            {
                method: "DELETE"
            }
        );

        await loadHistory();

        toast("Riwayat berhasil dihapus.");

    } catch (error) {
        console.error(error);
        alert("Gagal menghapus riwayat: " + error.message);
    }
}


$("#refreshBtn")?.addEventListener("click", loadHistory);


// ================= INIT =================

if (location.hash === "#home") {
    stack = ["home"];
    show("home");
}

loadModel().catch(() => {});
loadHistory();