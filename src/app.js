const express = require('express');
const orchestatorRoutes = require('./routes/orchestator.routes');

const app = express();

// Middleware para interpretar peticiones JSON
app.use(express.json());

// Registrar rutas
app.use('/', orchestatorRoutes);

module.exports = app;