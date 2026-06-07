const WebSocket = require('ws');

const appId = '33tnhLXV1LG0FDXLuk4HB';
const token = 'pat_371fbe516ae0e25fe764f5bfc829f38746b697b3ef1cef783dbf1d8a4098b803';

async function testFullFlow() {
    try {
        console.log('1. Fetching accounts...');
        const accountsResponse = await fetch('https://api.derivws.com/trading/v1/options/accounts', {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Deriv-App-ID': appId,
            },
        });
        const accountsData = await accountsResponse.json();
        if (!accountsResponse.ok) {
            console.error('Fetch accounts failed:', accountsData);
            return;
        }
        
        const accounts = accountsData.data || [];
        const demoAccount = accounts.find(a => a.account_type === 'demo' || a.account_id.startsWith('VR') || a.account_id.startsWith('DOT'));
        if (!demoAccount) {
            console.error('No demo account found');
            return;
        }
        
        const accountId = demoAccount.account_id;
        console.log(`2. Found demo account: ${accountId}. Requesting OTP...`);
        
        const otpResponse = await fetch(`https://api.derivws.com/trading/v1/options/accounts/${accountId}/otp`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Deriv-App-ID': appId,
            },
        });
        const otpData = await otpResponse.json();
        if (!otpResponse.ok) {
            console.error('OTP generation failed:', otpData);
            return;
        }
        
        const wsUrl = otpData.data?.url || otpData.websocket_url || otpData.url;
        console.log('3. OTP generated successfully. WebSocket URL:', wsUrl);
        
        console.log('4. Connecting to WebSocket...');
        const ws = new WebSocket(wsUrl);
        ws.on('open', () => {
            console.log('WebSocket connection successfully opened!');
            ws.send(JSON.stringify({ ping: 1 }));
        });
        ws.on('message', (data) => {
            console.log('WebSocket message received:', data.toString());
            ws.close();
        });
        ws.on('error', (err) => {
            console.error('WebSocket error:', err.message);
        });
        ws.on('close', (code, reason) => {
            console.log('WebSocket closed:', code, reason.toString());
        });
        
    } catch (err) {
        console.error('Flow failed:', err);
    }
}

testFullFlow();
