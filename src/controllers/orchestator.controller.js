

function health(req, res) {

    res.status(200).json({
        status: 'ok',
        service: 'orchestator-service'
    });
}

async function exec(req, res) {

        res.status(201).json({

            "dataId": "6772c1f3e2a0b12345678901",
            "predictionId": "ab98fa03c1d0e12345678901",
            "prediction": 132.7,
            "timestamp": "2025-11-19T10:00:02.123Z"
        });
}

module.exports = {
    health,
    exec
};