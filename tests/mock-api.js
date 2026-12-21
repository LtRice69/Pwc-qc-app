// Fake Shop Schedule for browser tests: answers {phone:1, pin, fn, args} like the real v28 phone route.
function mock(today) {
  const add = n => { const d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const S = {
    calls: [],
    workers: ['Alex', 'Sam', 'Jordan', 'Pat', 'Casey'],
    jobs: [{ id: 'J1', name: 'Sample Library', short: 'Sample Library', color: '#f0a23b' }, { id: 'J2', name: 'Sample School', short: 'Sample School', color: '#5aa9e6' }, { id: 'DV', name: 'Delivery', short: 'Delivery', color: '#3fbf7f' }],
    items: [
      { id: 't1', date: today, worker: 'Alex', rank: 1, job: 'J1', task: 'Assemble base cabinets', hrs: 6, act: 0, status: 'Active', note: 'Room 101 first' },
      { id: 't2', date: today, worker: 'Alex', rank: 2, job: 'J2', task: 'Edgeband panels', hrs: 2, act: 0, status: 'To Do' },
      { id: 't3', date: today, worker: 'Sam', rank: 1, job: 'J2', task: 'CNC cut', hrs: 8, act: 0, status: 'To Do' },
      { id: 't4', date: add(1), worker: 'Alex', rank: 1, job: 'J1', task: 'Install hardware', hrs: 4, act: 0, status: 'To Do' },
      { id: 'dv1', date: today, worker: 'Casey', rank: 1, job: 'DV', task: 'Deliver Sample Library', hrs: 4, act: 0, status: 'To Do', dv: 'S00001' }
    ],
    dl: [{ odoo: 'S00001', type: 'Delivery', date: today, time: '7:30 AM', job: 'Sample Library', shipped: false, site: 'Sample Library', address: '100 Main St, Anytown', phone: '555-555-0100', files: 1, fl: [{ name: 'Check List.pdf', url: 'https://example.com/cl.pdf' }], driver: { name: 'Casey', time: '7:30 AM', hrs: 4 } }]
  };
  S.handle = body => {
    S.calls.push(body);
    const role = body.pin === '4321' ? 'Lead' : 'View';
    const a = body.args || [];
    const need = () => { if (role === 'View') throw new Error('Needs the Lead PIN.'); };
    switch (body.fn) {
      case 'getBootstrap': return { role, workers: S.workers, jobs: S.jobs, today, statuses: [] };
      case 'getRange': return { items: S.items.filter(x => x.date >= a[0] && x.date <= a[1]), jobs: S.jobs, notes: [], off: [{ date: add(1), worker: 'Sam' }] };
      case 'getDeliveries': return S.dl;
      case 'setStatus': { const x = S.items.find(i => i.id === a[0]); if (/^H-/.test(a[1])) need(); x.status = a[1]; x.act = a[2]; if (x.dv && a[1] === 'Done') S.dl.find(d => d.odoo === x.dv).shipped = true; return { ok: true }; }
      case 'saveAssignment': { need(); const x = S.items.find(i => i.id === a[0].id); Object.assign(x, a[0]); return { ok: true }; }
      case 'moveAssignment': { need(); const x = S.items.find(i => i.id === a[0]); x.date = a[1]; x.worker = a[2]; return { ok: true }; }
      default: throw new Error('Not allowed: ' + body.fn);
    }
  };
  return S;
}
module.exports = { mock };
