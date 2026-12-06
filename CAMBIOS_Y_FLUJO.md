# Orquestador: cambios, flujo y mejoras futuras

**Proyecto:** Sistema distribuido de predicción de consumo eléctrico
**Asignatura:** Sistemas Operativos y Distribuidos
**Microservicio:** `orchestrator-service` (puerto `8080`)
**Fecha:** 6 de diciembre de 2026

---

## 1. Contexto y problema

El orquestador era un esqueleto: exponía los endpoints, pero no coordinaba nada.

* `src/services/orchestator.service.js` estaba **vacío**.
* `POST /executions` devolvía un JSON **fijo con datos inventados** (`dataId`, `predictionId`, `prediction` y `timestamp` de ejemplo), sin llamar a ningún servicio.
* El cliente recibía siempre la misma respuesta aunque los servicios internos estuvieran caídos.

El objetivo era que `POST /executions` ejecutara el flujo real:

1. Pedir una muestra nueva al `acquisition-service`.
2. Enviar sus `features` al `prediction-service`.
3. Devolver al cliente una respuesta compacta con los identificadores y la predicción.

---

## 2. Cambios realizados

### 2.1. Servicio de orquestación (`src/services/orchestator.service.js`)

Implementado desde cero con estas responsabilidades:

| Función | Responsabilidad |
| :--- | :--- |
| `requestJson(url, options)` | Realiza la petición HTTP, aplica timeout y traduce fallos a errores con estado HTTP. |
| `acquireSample()` | `POST` a `ACQUISITION_URL` y validación de que la respuesta trae `dataId` y `features`. |
| `requestPrediction(sample, correlationId)` | `POST` a `PREDICTION_URL` con las features y los metadatos; valida que llegue una predicción numérica. |
| `execute(correlationId)` | Encadena los dos pasos y construye la respuesta final. |

Detalles relevantes:

* **Timeout** por llamada con `AbortSignal.timeout(REQUEST_TIMEOUT_MS)` (20 000 ms por defecto, superior a los 15 000 ms de `KUNNA_TIMEOUT_MS`).
* **Errores diferenciados**: `504` si se agota el tiempo, `502` si el servicio no responde, responde con error o devuelve datos inválidos.
* **`correlationId`**: se genera con `crypto.randomUUID()` o se toma de la cabecera `x-correlation-id`, y se propaga en `meta` al `prediction-service` para poder trazar una petición en los logs de los tres servicios.

### 2.2. Controlador (`src/controllers/orchestator.controller.js`)

* `exec()` deja de devolver datos falsos: invoca `orchestatorService.execute()`.
* Responde `200 OK` con el resultado real (el contrato define `200 OK` para este endpoint).
* Mapea los errores del servicio a `502`, `504` o `500` (error inesperado del propio orquestador) y registra el fallo en consola.
* `health()` responde `200 { status: 'ok', service: 'orchestrator-service' }` según el contrato.

### 2.3. Configuración (`.env` y `.env.docker`)

* Añadida la variable `REQUEST_TIMEOUT_MS=20000`.
* Corregido `.env.docker`: apuntaba a `localhost:3001` y `localhost:3002`, lo que no funciona dentro de un contenedor. Ahora usa los nombres de servicio de Docker Compose:
  * `ACQUISITION_URL=http://acquisition-service:3001/samples`
  * `PREDICTION_URL=http://prediction-service:3002/predictions`

### 2.4. Documentación (`README.md`)

Actualizada la sección de funcionamiento para describir el timeout, los códigos de error y la compatibilidad del `dataId`.

### 2.5. Archivos NO modificados

No se han tocado `acquisition-service` ni `prediction-service`, ni el `docker-compose.yml` común.

---

## 3. Flujo de una ejecución

```mermaid
sequenceDiagram
    autonumber
    participant Cliente
    participant Orq as orchestrator-service (:8080)
    participant Acq as acquisition-service (:3001)
    participant Kunna as API Kunna
    participant Pred as prediction-service (:3002)
    participant Mongo as MongoDB

    Cliente->>Orq: POST /executions (x-correlation-id opcional)
    Orq->>Acq: POST /samples {}
    Acq->>Kunna: Consulta de medidas
    Kunna-->>Acq: Registros de consumo
    Acq->>Mongo: Guarda muestra (prepared_samples)
    Acq-->>Orq: 201 { dataId, features[7], featureCount, createdAt }
    Orq->>Pred: POST /predictions { features, meta }
    Pred->>Pred: Normaliza + inferencia ONNX
    Pred->>Mongo: Guarda predicción (predictions)
    Pred-->>Orq: 201 { predictionId, prediction, timestamp, latencyMs }
    Orq-->>Cliente: 200 { dataId, predictionId, prediction, timestamp }
```

### 3.1. Petición del cliente

```http
POST http://localhost:8080/executions
Content-Type: application/json
x-correlation-id: 0f8fad5b-d9cb-469f-a165-70867728950e   (opcional)

{}
```

### 3.2. Paso 1: adquisición

El orquestador llama a `POST /samples` y recibe:

```json
{
  "dataId": "6772c1f3e2a0b12345678901",
  "features": [120.5, 118.3, 115.2, 14, 2, 11, 19],
  "featureCount": 7,
  "createdAt": "2025-11-19T10:00:00.000Z"
}
```

### 3.3. Paso 2: predicción

El orquestador envía:

```json
{
  "features": [120.5, 118.3, 115.2, 14, 2, 11, 19],
  "meta": {
    "dataId": "6772c1f3e2a0b12345678901",
    "source": "orchestrator",
    "correlationId": "0f8fad5b-d9cb-469f-a165-70867728950e"
  }
}
```

### 3.4. Respuesta final

```json
{
  "dataId": "6772c1f3e2a0b12345678901",
  "predictionId": "ab98fa03c1d0e12345678901",
  "prediction": 132.7,
  "timestamp": "2025-11-19T10:00:02.123Z"
}
```

### 3.5. Códigos de error

| Código | Cuándo | Respuesta |
| :---: | :--- | :--- |
| `200` | Flujo completo correcto | Resultado compacto |
| `502` | Un servicio interno falla, responde con error, no es accesible o devuelve datos inválidos | `{ "error": "..." }` |
| `504` | Un servicio interno supera `REQUEST_TIMEOUT_MS` | `{ "error": "Timeout al llamar a ..." }` |
| `500` | Error inesperado en el propio orquestador | `{ "error": "Error interno del orquestador" }` |

---

## 4. Variables de entorno

| Variable | Valor por defecto | Descripción |
| :--- | :--- | :--- |
| `PORT` | `8080` | Puerto HTTP del orquestador |
| `ACQUISITION_URL` | `http://localhost:3001/samples` | Endpoint de adquisición |
| `PREDICTION_URL` | `http://localhost:3002/predictions` | Endpoint de predicción |
| `REQUEST_TIMEOUT_MS` | `20000` | Timeout de cada llamada interna |

En Docker Compose, `ACQUISITION_URL` y `PREDICTION_URL` se inyectan desde el `.env` raíz con los nombres de servicio de la red de Compose.

---

## 5. Cómo probarlo

### 5.1. En local

Requisitos: MongoDB en marcha, `acquisition-service` y `prediction-service` arrancados.

```powershell
node server.js
```

Comprobaciones:

```powershell
# Salud del orquestador
curl http://localhost:8080/health

# Flujo completo
curl -X POST http://localhost:8080/executions `
  -H "Content-Type: application/json" `
  -H "x-correlation-id: prueba-123" `
  -d "{}"
```

### 5.2. Con Docker Compose

Desde la carpeta `repositorios`:

```powershell
docker compose up -d --build
docker compose logs -f orchestrator-service
```

```powershell
curl -X POST http://localhost:8080/executions -H "Content-Type: application/json" -d "{}"
```

### 5.3. Casos de error

* Parar `prediction-service` y lanzar `POST /executions` → debe responder `502`.
* Poner un `REQUEST_TIMEOUT_MS` muy bajo y relanzar → debe responder `504`.

---

## 6. Validación realizada

* `node --check` sobre el servicio y el controlador: sintaxis correcta.
* Pruebas con `fetch` simulado (sin depender de MongoDB ni Kunna):
  * Flujo correcto → `200` con `{ dataId, predictionId, prediction, timestamp }`.
  * `acquisition` responde `500` → `502`.
  * Timeout → `504`.
  * `prediction` devuelve una respuesta inválida → `502`.
  * Error de red → `502`.

---

## 7. Limitaciones conocidas

1. **No se comprueba `/ready`**: el orquestador llama directamente a predicción; si el modelo no está cargado, el error llega como `502` en lugar de informar de que el servicio no está listo.
2. **Sin reintentos**: un fallo transitorio de red se propaga inmediatamente.
3. **Sin persistencia de ejecuciones**: el orquestador no guarda un histórico de orquestaciones.
4. **Sin autenticación ni límite de peticiones**: `POST /executions` está abierto.
5. **Nomenclatura**: los archivos internos usan `orchestator` en lugar de `orchestrator` (aunque `GET /health` ya responde `"orchestrator-service"`).
6. **Sin tests automatizados** en el repositorio.

---

## 8. Mejoras futuras

### 8.1. Resiliencia

* **Reintentos con backoff exponencial** para errores de red o `5xx` transitorios.
* **Circuit breaker** para dejar de llamar a un servicio caído durante un tiempo.
* **Timeouts diferenciados** por servicio (`ACQUISITION_TIMEOUT_MS`, `PREDICTION_TIMEOUT_MS`).
* **Comprobar `/health` y `/ready`** antes de usar un servicio, o degradar la respuesta indicando qué servicio falla.

### 8.2. Observabilidad

* **Logs estructurados** (JSON) incluyendo `correlationId`, servicio y duración.
* **Métricas** (Prometheus/OpenTelemetry): peticiones, errores, latencia por etapa.
* **Devolver el `correlationId`** en la respuesta y en la cabecera para facilitar el soporte.
* **Healthcheck del orquestador** en `docker-compose.yml` (ahora no tiene).

### 8.3. Contratos y validación

* **Validar el body** de entrada con `zod` o `joi` (aunque hoy sea `{}`, se prevén filtros futuros: fecha, edificio, modo `live`/`last`).
* **Contratos compartidos** o tests de contrato entre servicios.

### 8.4. Seguridad

* **Autenticación** (API key o JWT) y **rate limiting** en `POST /executions`.
* **No versionar credenciales**: el token de Kunna está en los `.env` en claro; convendría rotarlo y usar secretos.
* **Validación de la cabecera `x-correlation-id`** (longitud/formato) antes de propagarla.

### 8.5. Funcionalidad

* **Modo asíncrono**: devolver `202 Accepted` con un `jobId` y consultar el resultado después, para peticiones largas.
* **Histórico de ejecuciones** en MongoDB (estado, duración, errores).
* **Reintento manual** de una ejecución fallida.

### 8.6. Calidad y despliegue

* **Tests unitarios** del servicio con `fetch` simulado y **tests de integración** con `nock`/`msw`.
* **CI** (GitHub Actions) con `npm test` y `node --check`.
* **Renombrar** `orchestator` → `orchestrator` de forma consistente.
* **Apagado ordenado** (`SIGTERM`): cerrar el servidor HTTP antes de salir.

---

## 9. Resumen de archivos tocados

| Archivo | Cambio |
| :--- | :--- |
| `src/services/orchestator.service.js` | Implementación completa de la orquestación |
| `src/controllers/orchestator.controller.js` | Eliminación de la respuesta falsa; llamada al servicio y gestión de errores |
| `.env` | Añadido `REQUEST_TIMEOUT_MS` |
| `.env.docker` | URLs de servicio corregidas y `REQUEST_TIMEOUT_MS` |
| `README.md` | Documentación del timeout, errores y compatibilidad del `dataId` |
| `CAMBIOS_Y_FLUJO.md` | Este documento |
