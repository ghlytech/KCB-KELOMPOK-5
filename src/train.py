import os
import sys
import json
import numpy as np
import tensorflow as tf
import tf2onnx.convert
from tensorflow.keras import layers, models

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CROPS_DIR = os.path.join(BASE_DIR, "multitrash_crops")
TRAIN_DIR = os.path.join(CROPS_DIR, "train")
VALID_DIR = os.path.join(CROPS_DIR, "valid")
MODEL_DIR = os.path.join(BASE_DIR, "..", "model")
SAVED_MODEL_DIR = os.path.join(MODEL_DIR, "saved_model")
ONNX_PATH = os.path.join(MODEL_DIR, "ecodetect.onnx")

os.makedirs(MODEL_DIR, exist_ok=True)

IMAGE_SIZE = (224, 224)
BATCH_SIZE = 32
INITIAL_EPOCHS = 8
FINE_TUNE_EPOCHS = 8
SEED = 42

if not os.path.isdir(TRAIN_DIR):
    raise FileNotFoundError(
        f"Folder dataset tidak ditemukan: {TRAIN_DIR}. Jalankan crop_yolo.py terlebih dahulu."
    )

train_ds = tf.keras.utils.image_dataset_from_directory(
    TRAIN_DIR,
    seed=SEED,
    image_size=IMAGE_SIZE,
    batch_size=BATCH_SIZE
)

if os.path.isdir(VALID_DIR):
    val_ds = tf.keras.utils.image_dataset_from_directory(
        VALID_DIR,
        seed=SEED,
        image_size=IMAGE_SIZE,
        batch_size=BATCH_SIZE
    )
else:
    train_ds = tf.keras.utils.image_dataset_from_directory(
        TRAIN_DIR,
        validation_split=0.2,
        subset="training",
        seed=SEED,
        image_size=IMAGE_SIZE,
        batch_size=BATCH_SIZE
    )
    val_ds = tf.keras.utils.image_dataset_from_directory(
        TRAIN_DIR,
        validation_split=0.2,
        subset="validation",
        seed=SEED,
        image_size=IMAGE_SIZE,
        batch_size=BATCH_SIZE
    )

class_names = train_ds.class_names
if len(class_names) < 2:
    raise ValueError("Dataset harus memiliki minimal dua kelas.")

with open(os.path.join(MODEL_DIR, "labels.json"), "w", encoding="utf-8") as f:
    json.dump(class_names, f, indent=2)

# Hitung bobot kelas yang seimbang (sqrt agar kelas mayoritas seperti plastic tidak tertekan)
counts = []
for name in class_names:
    folder = os.path.join(TRAIN_DIR, name)
    counts.append(len([fn for fn in os.listdir(folder) if not fn.startswith(".")]))
max_count = max(counts)
class_weights = {
    i: min(2.0, float(np.sqrt(max_count / max(1, count))))
    for i, count in enumerate(counts)
}
print("Kelas:", class_names)
print("Jumlah per kelas:", dict(zip(class_names, counts)))
print("Class weights:", class_weights)

AUTOTUNE = tf.data.AUTOTUNE

data_augmentation = tf.keras.Sequential([
    layers.RandomFlip("horizontal"),
    layers.RandomRotation(0.08),
    layers.RandomZoom(0.10),
    layers.RandomContrast(0.10),
])

train_ds = (
    train_ds
    .ignore_errors()
    .map(lambda x, y: (data_augmentation(x, training=True), y), num_parallel_calls=AUTOTUNE)
    .prefetch(AUTOTUNE)
)
val_ds = val_ds.ignore_errors().prefetch(AUTOTUNE)

# Arsitektur JST (CNN Transfer Learning MobileNetV2 224x224)
base_model = tf.keras.applications.MobileNetV2(
    input_shape=(224, 224, 3),
    include_top=False,
    weights="imagenet"
)
base_model.trainable = False

inputs = layers.Input(shape=(224, 224, 3), name="input_1")
x = layers.Rescaling(1.0 / 127.5, offset=-1.0)(inputs)
x = base_model(x, training=False)
x = layers.GlobalAveragePooling2D()(x)
x = layers.Dense(128, activation="relu")(x)
x = layers.Dropout(0.3)(x)
outputs = layers.Dense(len(class_names), activation="softmax", name="output_0")(x)

model = models.Model(inputs, outputs)

model.compile(
    optimizer=tf.keras.optimizers.Adam(learning_rate=1e-3),
    loss="sparse_categorical_crossentropy",
    metrics=["accuracy"]
)

callbacks = [
    tf.keras.callbacks.EarlyStopping(
        monitor="val_loss",
        patience=4,
        restore_best_weights=True
    ),
    tf.keras.callbacks.ReduceLROnPlateau(
        monitor="val_loss",
        factor=0.5,
        patience=2,
        min_lr=1e-6
    ),
    tf.keras.callbacks.ModelCheckpoint(
        os.path.join(BASE_DIR, "best_model.keras"),
        monitor="val_accuracy",
        save_best_only=True
    )
]

print("\n=== Tahap 1: Training Classifier Head ===")
model.fit(
    train_ds,
    validation_data=val_ds,
    epochs=INITIAL_EPOCHS,
    class_weight=class_weights,
    callbacks=callbacks
)

print("\n=== Tahap 2: Fine-Tuning Top 50 Layers ===")
base_model.trainable = True
for layer in base_model.layers[:-50]:
    layer.trainable = False

model.compile(
    optimizer=tf.keras.optimizers.Adam(learning_rate=1e-4),
    loss="sparse_categorical_crossentropy",
    metrics=["accuracy"]
)

model.fit(
    train_ds,
    validation_data=val_ds,
    epochs=FINE_TUNE_EPOCHS,
    class_weight=class_weights,
    callbacks=callbacks
)

# Muat bobot terbaik jika tersimpan
best_keras_path = os.path.join(BASE_DIR, "best_model.keras")
if os.path.isfile(best_keras_path):
    model = tf.keras.models.load_model(best_keras_path)

model.save(os.path.join(BASE_DIR, "ecodetect_cnn.keras"))

print("\n=== Mengekspor SavedModel & ONNX ===")
model.export(SAVED_MODEL_DIR)
sys.argv = [
    "tf2onnx.convert",
    "--saved-model", SAVED_MODEL_DIR,
    "--output", ONNX_PATH,
    "--opset", "13"
]
tf2onnx.convert.main()

print("Training selesai!")
print("Model ONNX tersimpan di:", ONNX_PATH)
print("Labels tersimpan di:", os.path.join(MODEL_DIR, "labels.json"))
