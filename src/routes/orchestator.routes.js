const express = require('express');
const controller = require('../controllers/orchestator.controller');

const router = express.Router();

// Comprobar el estado del microservicio
router.get('/health', controller.health);

// Ejecutar el flujo completo de orquestación
router.post('/executions', controller.exec);

module.exports = router;