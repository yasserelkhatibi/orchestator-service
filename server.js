require('dotenv').config();

const app = require('./src/app');

const PORT = process.env.PORT || 8080;

async function iniciar() {

    app.listen(PORT, () => {
        console.log(`Servidor en http://localhost:${PORT}`);
    });
}

iniciar().catch(error => {
    console.error('Error al iniciar el servidor:', error);
    process.exit(1);
});
