from pathlib import Path
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
BASE = SCRIPT_DIR / "multitrash_raw"
OUTPUT = SCRIPT_DIR / "multitrash_crops"

CLASSES = [
    "biowaste",
    "glass",
    "metal",
    "other",
    "paper",
    "plastic",
    "styrofoam",
    "wrapper"
]

EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}

total = 0

for split in ["train", "valid", "test"]:
    image_dir = BASE / split / "images"
    label_dir = BASE / split / "labels"

    if not image_dir.exists() or not label_dir.exists():
        print(f"Folder {split} tidak ditemukan!")
        continue

    for image_path in image_dir.iterdir():
        if image_path.suffix.lower() not in EXTENSIONS:
            continue

        label_path = label_dir / (image_path.stem + ".txt")

        if not label_path.exists():
            continue

        try:
            with Image.open(image_path) as original:
                img = original.convert("RGB")
                width, height = img.size

                for number, line in enumerate(
                    label_path.read_text().splitlines()
                ):
                    values = line.split()

                    if len(values) < 5:
                        continue

                    class_id = int(float(values[0]))

                    if class_id < 0 or class_id >= len(CLASSES):
                        continue

                    if len(values) == 5:
                        x_center, y_center, box_w, box_h = map(
                            float, values[1:5]
                        )
                        x1 = max(0, int((x_center - box_w / 2) * width))
                        y1 = max(0, int((y_center - box_h / 2) * height))
                        x2 = min(width, int((x_center + box_w / 2) * width))
                        y2 = min(height, int((y_center + box_h / 2) * height))
                    else:
                        coords = list(map(float, values[1:]))
                        if len(coords) < 6 or len(coords) % 2 != 0:
                            continue
                        xs = coords[0::2]
                        ys = coords[1::2]
                        x1 = max(0, int(min(xs) * width))
                        y1 = max(0, int(min(ys) * height))
                        x2 = min(width, int(max(xs) * width))
                        y2 = min(height, int(max(ys) * height))

                    if x2 <= x1 or y2 <= y1:
                        continue

                    crop = img.crop((x1, y1, x2, y2))

                    if crop.width < 40 or crop.height < 40:
                        continue

                    class_name = CLASSES[class_id]
                    if class_name == "other":
                        continue
                    save_dir = OUTPUT / split / class_name
                    save_dir.mkdir(parents=True, exist_ok=True)

                    filename = (
                        f"{image_path.stem}_{number}.jpg"
                    )

                    crop.save(save_dir / filename, quality=95)
                    total += 1

        except Exception as error:
            print(f"Gagal membaca {image_path.name}: {error}")

print("\nSELESAI!")
print("Total objek berhasil di-crop:", total)
print("Hasil tersimpan di:", OUTPUT)

for class_name in CLASSES:
    folder = OUTPUT / "train" / class_name
    count = len(list(folder.glob("*.jpg"))) if folder.exists() else 0
    print(f"{class_name}: {count} gambar train")