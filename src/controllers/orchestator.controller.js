const orchestatorService = require('../services/orchestator.service');

function health(req, res) {

    res.status(200).json({
        status: 'ok',
        service: 'orchestrator-service'
    });
}

async function exec(req, res) {

    try {

        // Permite propagar un id de correlación desde el cliente para trazar
        // la petición por los logs de los tres microservicios.
        const correlationId = req.get('x-correlation-id');

        const resultado = await orchestatorService.execute(correlationId);

        res.status(200).json(resultado);

    } catch (error) {

        console.error('Error en la orquestación:', error.message);

        const status = error.status === 502 || error.status === 504
            ? error.status
            : 500;

        res.status(status).json({
            error: status === 500
                ? 'Error interno del orquestador'
                : error.message
        });
    }
}

module.exports = {
    health,
    exec
};
