// Runs against a local fake relay: no real SMS is sent.
process.env.SMSINDIAHUB_API_KEY = 'test-key';
const http = require('http');
const axios = require('axios');
const sms = require('./smsIndiaHubService');
const { sendOTP } = require('../utils/notifications');

let server, reply, lastUrl;
beforeAll((done) => {
  server = http.createServer((req, res) => {
    lastUrl = new URL(req.url, 'http://x');
    res.writeHead(reply.status, { 'Content-Type': 'text/plain' }).end(reply.body); // the Worker answers text/plain
  }).listen(0, '127.0.0.1', done);
});
afterAll((done) => { server.close(done); });
beforeEach(() => {
  process.env.SMS_INDIA_HUB_URL = `http://127.0.0.1:${server.address().port}`;
  reply = { status: 200, body: '{"ErrorCode":"000","JobId":"1"}' };
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test.each(['9123456789', '+919123456789'])('sends %s through the relay as 919123456789', async (phone) => {
  await expect(sms.sendOTP(phone, '111222')).resolves.toMatchObject({ success: true, messageId: '1' });
  expect(lastUrl.pathname).toBe('/vendorsms/pushsms.aspx');
  expect(lastUrl.searchParams.get('msisdn')).toBe('919123456789');
  expect(lastUrl.searchParams.get('msg')).toContain('111222');
});

test('goes direct when SMS_INDIA_HUB_URL is unset', () => {
  delete process.env.SMS_INDIA_HUB_URL;
  expect(sms.baseUrl).toBe('https://cloud.smsindiahub.in/vendorsms/pushsms.aspx');
});

test.each([
  [200, '{"ErrorCode":"021","ErrorMessage":"no balance 111222"}'],
  [200, 'Failed#Parameter Missing'],
  [403, 'Forbidden: 203.0.113.10'],
  [502, 'Relay could not reach SMS India Hub'],
])('HTTP %i %s is a failure and the OTP is not logged', async (status, body) => {
  reply = { status, body };
  await expect(sendOTP('9123456789', '111222')).rejects.toThrow(/SMS sending failed/);
  expect(console.error).toHaveBeenCalled();
  expect(JSON.stringify(console.error.mock.calls)).not.toMatch(/111222|test-key/);
});

test('timeout is a failure and is not retried', async () => {
  const get = jest.spyOn(axios, 'get').mockRejectedValue(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }));
  await expect(sms.sendOTP('9123456789', '111222')).rejects.toThrow(/timeout/);
  expect(get).toHaveBeenCalledTimes(1);
});
