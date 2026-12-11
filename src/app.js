const cors = require("cors");

const express = require('express');
const orchestatorRoutes = require('./routes/orchestator.routes');

const app = express();

// Habilitar CORS
app.use(cors());

// Middleware para interpretar peticiones JSON
app.use(express.json());


// Registrar rutas
app.use('/', orchestatorRoutes);

module.exports = app;
