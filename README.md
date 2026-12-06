# Microservicio de Orquestación (`orquestator-service`)

**Asignatura:** Sistemas Operativos y Distribuidos  
**Grado:** Ingeniería en Inteligencia Artificial

---

## 1. ¿Qué hace este servicio?
`orquestator-service` actúa como **punto de entrada único (fachada / coordinador)** del sistema distribuido. Su función es automatizar el flujo completo de extremo a extremo para que el cliente o frontend no tenga que hablar directamente con los servicios internos de adquisición y predicción.

Expone una API REST en el puerto **`8080`** con dos endpoints:
* `GET /health`: comprueba que el orquestador está en funcionamiento (`{ "status": "ok", "service": "orchestator-service" }`).
* `POST /executions`: ejecuta el flujo completo de adquisición + predicción y devuelve una respuesta compacta con `{ dataId, predictionId, prediction, timestamp }`.

---

## 2. ¿Cómo lo hace?
Sigue la misma arquitectura modular por capas que el resto de microservicios (`routes` → `controllers` → `services`):

1. **Enrutamiento (`src/routes/orchestator.routes.js`):** expone `GET /health` y `POST /executions`.
2. **Controlador (`src/controllers/orchestator.controller.js`):** recibe la petición HTTP del cliente, delega la ejecución en el servicio de orquestación y gestiona la respuesta o los códigos de error (`502 Bad Gateway`, `504 Gateway Timeout`, `500 Internal Server Error`).
3. **Servicio de orquestación (`src/services/orchestator.service.js`):** coordina las llamadas HTTP internas:
   * Paso 1: realiza `POST` a `ACQUISITION_URL` (`http://acquisition-service:3001/samples`) para obtener `{ dataId, features }`.
   * Paso 2: realiza `POST` a `PREDICTION_URL` (`http://prediction-service:3002/predictions`) enviando `{ features, dataId, meta: { dataId, source: "orchestrator", correlationId } }`. El `dataId` también se envía en la raíz por compatibilidad con la implementación actual de `prediction-service`.
   * Paso 3: combina los identificadores y la predicción en la respuesta final para el cliente.
   * Manejo de errores: cada llamada interna usa un timeout configurable (`REQUEST_TIMEOUT_MS`, 15000 ms por defecto). Si un servicio no responde a tiempo se devuelve `504 Gateway Timeout`; si falla, responde con un estado de error o devuelve datos inválidos, `502 Bad Gateway`. El `correlationId` se puede recibir en la cabecera `x-correlation-id` y se propaga a los servicios internos.

---

## 3. Tecnologías utilizadas
* **Runtime:** Node.js (CommonJS)
* **Framework web:** Express (`^5.3.0`)
* **Configuración:** `dotenv` (`^18.0.10`) mediante variables de entorno (`PORT`, `ACQUISITION_URL`, `PREDICTION_URL`)
* **Comunicación entre servicios:** peticiones HTTP REST (`fetch` nativo de Node.js 22)
* **Contenerización:** Docker (`Dockerfile` basado en `node:22-bookworm-slim`) y Docker Compose (`depends_on` hacia `acquisition-service` y `prediction-service`)

---

## 4. Relación con el resto del proyecto
Dentro de la arquitectura distribuida de 3 microservicios:
* **Es el único servicio expuesto hacia el cliente / Frontend:** el cliente solo invoca `POST /executions` en el puerto `8080`.
* **Coordina a:**
  * `acquisition-service` (puerto `3001`) para adquirir y guardar la muestra actual de consumo.
  * `prediction-service` (puerto `3002`) para ejecutar el modelo ONNX sobre esa muestra.
* **No tiene base de datos propia:** delega la persistencia en `acquisition-service` (muestras) y `prediction-service` (predicciones).

---

## 5. Diagramas de Arquitectura y Flujo

### Flujo completo de orquestación (`POST /executions`)

```mermaid
sequenceDiagram
    autonumber
    participant Client as Cliente / Frontend
    participant Orq as orquestator-service (:8080)
    participant Acq as acquisition-service (:3001)
    participant Pred as prediction-service (:3002)

    Client->>Orq: POST /executions {}
    Orq->>Acq: POST /samples
    Acq-->>Orq: { dataId, features[7], featureCount, createdAt }
    Orq->>Pred: POST /predictions { features, meta: { dataId, source, correlationId } }
    Pred-->>Orq: { predictionId, prediction, timestamp, latencyMs }
    Orq-->>Client: 200 OK { dataId, predictionId, prediction, timestamp }
```

### Arquitectura general de microservicios

```mermaid
flowchart LR
    Client["Cliente / Postman"] -->|POST /executions| Orq["orquestator-service (:8080)"]
    Orq -->|POST /samples| Acq["acquisition-service (:3001)"]
    Orq -->|POST /predictions| Pred["prediction-service (:3002)"]
    Acq -->|Consulta| Kunna["API Kunna"]
    Acq --> Mongo[("MongoDB (:27017)")]
    Pred --> Mongo
```
