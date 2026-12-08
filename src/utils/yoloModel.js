import * as ort from 'onnxruntime-web';
import bestModelUrl from '../best.onnx?url';

let modelSessionPromise = null;

export const MODEL_CONFIG = {
  path: bestModelUrl,
  modelName: 'Custom YOLO (Mango Disease Detection)',
  dataset: 'Mango-Leaf-Diseases-v2',
  classes: ['Die Back', 'Healthy', 'Powder Mildew'],
  version: 'best',
  inputSize: 640,
  confThreshold: 0.5,
  iouThreshold: 0.45
};

export const CLASS_MAPPING = {
  0: {
    id: 'dieBack',
    disease: 'Die Back',
    description: 'Fungal disease causing branch dieback and tree decline',
    severity: 'High'
  },
  1: {
    id: 'healthy',
    disease: 'Healthy',
    description: 'Leaf is healthy with no visible disease',
    severity: 'None'
  },
  2: {
    id: 'powderMildew',
    disease: 'Powder Mildew',
    description: 'Fungal disease creating white powder-like coating',
    severity: 'Low'
  }
};

const loadImage = (imageData) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('Failed to load the selected image'));
  img.src = imageData;
});

const intersectionOverUnion = (a, b) => {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.width * a.height + b.width * b.height - intersection;
  return union > 0 ? intersection / union : 0;
};

const applyNms = (detections) => {
  const kept = [];
  for (const detection of [...detections].sort((a, b) => b.confidence - a.confidence)) {
    if (kept.every(existing => intersectionOverUnion(detection.bbox, existing.bbox) < MODEL_CONFIG.iouThreshold)) {
      kept.push(detection);
    }
  }
  return kept;
};

export const initializeYOLOModel = async () => {
  try {
    console.log(`🤖 Initializing ${MODEL_CONFIG.modelName}`);
    const response = await fetch(MODEL_CONFIG.path, { method: 'HEAD' });
    if (!response.ok) {
      throw new Error(`Model file not found at ${MODEL_CONFIG.path}`);
    }
    if (!modelSessionPromise) {
      modelSessionPromise = ort.InferenceSession.create(MODEL_CONFIG.path, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all'
      });
    }
    await modelSessionPromise;
    console.log(`✅ ${MODEL_CONFIG.modelName} Ready`);
    return {
      ...MODEL_CONFIG,
      loaded: true,
      loadedAt: new Date(),
      fileSize: response.headers.get('content-length')
    };
  } catch (error) {
    console.error(`❌ Failed to initialize ${MODEL_CONFIG.modelName}:`, error);
    throw error;
  }
};

export const runYOLOInference = async (imageData, confidence = MODEL_CONFIG.confThreshold) => {
  await initializeYOLOModel();
  const img = await loadImage(imageData);
  const session = await modelSessionPromise;

  const size = MODEL_CONFIG.inputSize;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#000';
  context.fillRect(0, 0, size, size);

  const scale = Math.min(size / img.width, size / img.height);
  const scaledWidth = img.width * scale;
  const scaledHeight = img.height * scale;
  const offsetX = (size - scaledWidth) / 2;
  const offsetY = (size - scaledHeight) / 2;
  context.drawImage(img, offsetX, offsetY, scaledWidth, scaledHeight);

  const pixels = context.getImageData(0, 0, size, size).data;
  const input = new Float32Array(3 * size * size);
  for (let i = 0; i < size * size; i++) {
    input[i] = pixels[i * 4] / 255;
    input[size * size + i] = pixels[i * 4 + 1] / 255;
    input[2 * size * size + i] = pixels[i * 4 + 2] / 255;
  }

  const feeds = {
    [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, size, size])
  };
  const output = await session.run(feeds);
  const outputTensor = output[session.outputNames[0]];
  const values = outputTensor.data;
  const shape = outputTensor.dims;

  let rowCount;
  let columnCount;
  let transposed = false;
  if (shape.length === 3 && shape[1] === 7) {
    rowCount = 7;
    columnCount = shape[2];
  } else if (shape.length === 3 && shape[2] === 7) {
    rowCount = 7;
    columnCount = shape[1];
    transposed = true;
  } else {
    throw new Error(`Unexpected model output shape: ${shape.join('x')}`);
  }

  const candidates = [];
  for (let column = 0; column < columnCount; column++) {
    let cx, cy, width, height, classScores;
    if (!transposed) {
      cx = values[column];
      cy = values[columnCount + column];
      width = values[2 * columnCount + column];
      height = values[3 * columnCount + column];
      classScores = [
        values[4 * columnCount + column],
        values[5 * columnCount + column],
        values[6 * columnCount + column]
      ];
    } else {
      const base = column * rowCount;
      cx = values[base];
      cy = values[base + 1];
      width = values[base + 2];
      height = values[base + 3];
      classScores = [
        values[base + 4],
        values[base + 5],
        values[base + 6]
      ];
    }

    let classIndex = 0;
    for (let index = 1; index < classScores.length; index++) {
      if (classScores[index] > classScores[classIndex]) classIndex = index;
    }
    const classScore = classScores[classIndex];
    if (classScore < confidence) continue;

    const modelX = cx - width / 2;
    const modelY = cy - height / 2;
    const x = Math.max(0, (modelX - offsetX) / scale);
    const y = Math.max(0, (modelY - offsetY) / scale);
    const boxWidth = Math.min(img.width - x, width / scale);
    const boxHeight = Math.min(img.height - y, height / scale);
    if (boxWidth <= 0 || boxHeight <= 0) continue;

    const classInfo = CLASS_MAPPING[classIndex];
    candidates.push({
      classIndex,
      className: classInfo.disease,
      classId: classInfo.id,
      confidence: Math.round(classScore * 100),
      bbox: {
        x: x / img.width,
        y: y / img.height,
        width: boxWidth / img.width,
        height: boxHeight / img.height
      },
      severity: classInfo.severity,
      description: classInfo.description
    });
  }

  return {
    model: MODEL_CONFIG,
    detections: applyNms(candidates).sort((a, b) => b.confidence - a.confidence),
    imageInfo: {
      width: img.width,
      height: img.height,
      processedAt: new Date()
    },
    metadata: {
      modelPath: MODEL_CONFIG.path,
      dataset: MODEL_CONFIG.dataset,
      confThreshold: confidence,
      iouThreshold: MODEL_CONFIG.iouThreshold
    }
  };
};

export const getClassInfo = (classIndex) => {
  return CLASS_MAPPING[classIndex] || CLASS_MAPPING[1];
};
