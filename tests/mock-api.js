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
      { id: 'dv1', date: today, worker: 'Casey', rank: 1, job: 'DV', task: 'Deliver Sample Library', hrs: 4, act: 0, status: 'To Do', dv: 'Sample Library' }
    ],
    notes: {}, off: [{ date: add(1), worker: 'Sam', reason: 'PTO' }],
    dl: [{ odoo: 'Sample Library', type: 'Ship date', date: today, time: '7:30 AM', job: 'J1', shipped: false, site: 'Sample Library', address: '100 Main St, Anytown', phone: '555-555-0100', files: 1, fl: [{ name: 'Check List.pdf', url: 'https://example.com/cl.pdf' }], driver: { name: 'Casey', time: '7:30 AM', hrs: 4 } },
      { odoo: 'Sample School', type: 'Ship date', date: add(1), time: '9:00 AM', job: 'J2', shipped: '', files: 0, fl: [], load: { qc: [3, 3], loaded: [1, 3], shipped: [1, 3] } }]
  };
  S.handle = body => {
    if (!body.inner) S.calls.push(body);
    const role = body.pin === '4321' ? 'Lead' : 'View';
    const a = body.args || [];
    const need = () => { if (role === 'View') throw new Error('Needs the Lead PIN.'); };
    switch (body.fn) {
      case 'getBootstrap': { const r = { role, workers: S.workers, jobs: S.jobs, today, statuses: [], tasks: ['Assemble', 'CNC cut', 'Sand'] }; if (a[0]) { r.first = S.handle({ fn: 'getRange', args: [today, today], pin: body.pin, inner: 1 }); r.firstDay = today; } return r; }
      case 'phoneSync': { if (S.noSync) throw new Error('Unknown action.'); return { range: S.handle({ fn: 'getRange', args: a, pin: body.pin, inner: 1 }), deliveries: S.dl, today }; }
      case 'getRange': return { items: S.items.filter(x => x.date >= a[0] && x.date <= a[1]), jobs: S.jobs, notes: Object.fromEntries(Object.entries(S.notes).filter(([d]) => d >= a[0] && d <= a[1])), off: S.off.filter(o => o.date >= a[0] && o.date <= a[1]) };
      case 'getDeliveries': return S.dl;
      case 'setStatus': { const x = S.items.find(i => i.id === a[0]); if (/^H-/.test(a[1])) need(); x.status = a[1]; x.act = a[2]; if (x.dv && a[1] === 'Done') S.dl.find(d => d.odoo === x.dv).shipped = today; return { ok: true }; }
      case 'saveAssignment': { need(); let x = a[0].id && S.items.find(i => i.id === a[0].id); if (!x) { x = { id: 'n' + S.items.length, rank: a[0].top ? 0 : 99 }; S.items.push(x); } const { top, ...rest } = a[0]; Object.assign(x, rest, { id: x.id }); return x.id; }
      case 'deleteAssignment': { need(); S.items = S.items.filter(i => i.id !== a[0]); return true; }
      case 'reorder': { need(); a[0].forEach((id, k) => { const x = S.items.find(i => i.id === id); if (x) x.rank = k + 1; }); return true; }
      case 'setOff': { need(); const [w, f, t, why] = a; S.off = S.off.filter(o => !(o.worker === w && o.date >= f && o.date <= t)); if (why) for (let d = f; d <= t; d = new Date(new Date(d + 'T12:00:00').getTime() + 864e5).toISOString().slice(0, 10)) S.off.push({ date: d, worker: w, reason: why }); return 1; }
      case 'setDayNote': { need(); S.notes[a[0]] = a[1]; return true; }
      case 'addManual': { need(); if (!a[0].name) throw new Error('Pick or type a job name first.'); const id = 'm' + S.dl.length; S.dl.push({ odoo: a[0].name, type: a[0].pickup ? 'Pick up' : 'Ship date', date: a[0].date, time: a[0].time || '', site: a[0].site || '', address: a[0].address || '', contact: a[0].contact || '', phone: a[0].phone || '', job: '', manual: true, id, note: a[0].note, files: 0, fl: [], shipped: '' }); return id; }
      case 'setDriver': { need(); const d = S.dl.find(x => x.odoo === a[0] && x.date === a[1]); if (!a[2]) { d.driver = null; return true; } d.driver = { name: a[2], time: a[3], hrs: a[4] }; return true; }
      case 'deleteManual': { need(); S.dl = S.dl.filter(d => d.id !== a[0]); return true; }
      case 'moveAssignment': { need(); const x = S.items.find(i => i.id === a[0]); x.date = a[1]; x.worker = a[2]; return { ok: true }; }
      default: throw new Error('Not allowed: ' + body.fn);
    }
  };
  return S;
}
module.exports = { mock };
