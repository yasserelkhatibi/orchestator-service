const crypto = require('crypto');

// URLs de los microservicios internos
const ACQUISITION_URL =
    process.env.ACQUISITION_URL || 'http://localhost:3001/samples';
const PREDICTION_URL =
    process.env.PREDICTION_URL || 'http://localhost:3002/predictions';

// Tiempo máximo de espera para cada llamada interna (ms)
// Superior a KUNNA_TIMEOUT_MS (15000 ms) para permitir que acquisition responda 504 antes.
const REQUEST_TIMEOUT_MS = Number(process.env.REQUEST_TIMEOUT_MS) || 20000;

/**
 * Crea un error con el código HTTP que el controlador devolverá al cliente.
 */
function createGatewayError(status, message) {
    const error = new Error(message);
    error.status = status;
    return error;
}

/**
 * Realiza una petición HTTP y devuelve el JSON de la respuesta.
 * Traduce los fallos de red a 502 y los timeouts a 504.
 */
async function requestJson(url, options = {}) {
    let response;

    try {
        response = await fetch(url, {
            ...options,
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });
    } catch (error) {
        if (error.name === 'TimeoutError' || error.name === 'AbortError') {
            throw createGatewayError(
                504,
                `Timeout al llamar a ${url}`
            );
        }
        throw createGatewayError(
            502,
            `No se pudo conectar con ${url}: ${error.message}`
        );
    }

    if (!response.ok) {
        throw createGatewayError(
            502,
            `${url} respondió con estado ${response.status}`
        );
    }

    try {
        return await response.json();
    } catch (error) {
        throw createGatewayError(
            502,
            `${url} devolvió una respuesta que no es JSON válido`
        );
    }
}

/**
 * Paso 1: pide al acquisition-service una muestra nueva.
 * Devuelve { dataId, features, featureCount, createdAt }.
 */
async function acquireSample() {
    const sample = await requestJson(ACQUISITION_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
    });

    if (
        !sample ||
        sample.dataId === undefined ||
        !Array.isArray(sample.features) ||
        sample.features.length === 0
    ) {
        throw createGatewayError(
            502,
            'acquisition-service devolvió una respuesta inválida'
        );
    }

    return sample;
}

/**
 * Paso 2: envía las features al prediction-service.
 * Devuelve { predictionId, prediction, timestamp, latencyMs }.
 */
async function requestPrediction(sample, correlationId) {
    const dataId = String(sample.dataId);

    const prediction = await requestJson(PREDICTION_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            features: sample.features,
            meta: {
                dataId,
                source: 'orchestrator',
                correlationId
            }
        })
    });

    if (!prediction || typeof prediction.prediction !== 'number') {
        throw createGatewayError(
            502,
            'prediction-service devolvió una respuesta inválida'
        );
    }

    return prediction;
}

/**
 * Ejecuta el flujo completo: adquisición + predicción.
 * Devuelve la respuesta compacta para el cliente/frontend.
 */
async function execute(correlationId = crypto.randomUUID()) {
    const sample = await acquireSample();
    const prediction = await requestPrediction(sample, correlationId);

    return {
        dataId: sample.dataId,
        predictionId: prediction.predictionId,
        prediction: prediction.prediction,
        timestamp: prediction.timestamp
    };
}

module.exports = {
    execute,
    acquireSample,
    requestPrediction
};
