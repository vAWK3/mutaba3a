import { expect, it } from 'vitest';
import { apiKeyOn, clientBase } from './helpers/payroll.js';
import { describePayrollHoursRead } from './helpers/payroll-hours-read-contract.js';
import { hoursFor, hoursHarness, hoursWorld, MONTH } from './helpers/payroll-hours.js';

describePayrollHoursRead('Memory', () => null);

it('a real API key is refused by its kind, whatever it may do', async () => {
  const w = await hoursWorld(hoursHarness(null));
  await w.file([hoursFor(w.employees[0])]);
  const res = await w.h.app.request(`${clientBase(w.profileId)}/hours?month=${MONTH}`, { headers: await apiKeyOn(w.h) });
  expect([401, 403]).toContain(res.status);
});
