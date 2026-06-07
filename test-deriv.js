const WebSocket = require('ws');

const appId = '33tnhLXV1LG0FDXLuk4HB';
const token = 'pat_371fbe516ae0e25fe764f5bfc829f38746b697b3ef1cef783dbf1d8a4098b803';

// Test connecting to Deriv WebSocket with the provided App ID
const ws = new WebSocket(`wss://ws.derivws.com/websockets/v3?app_id=${appId}`);

ws.on('open', () => {
    console.log('Opened websocket connection with App ID:', appId);
    // Send authorize with the PAT
    ws.send(JSON.stringify({ authorize: token }));
});

ws.on('message', (data) => {
    console.log('Received message:', data.toString());
});

ws.on('error', (err) => {
    console.error('Websocket error:', err.message);
});

ws.on('close', (code, reason) => {
    console.log('Websocket closed:', code, reason.toString());
});
