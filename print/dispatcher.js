const { BrowserWindow } = require('electron');
const { print: printSystem } = require('pdf-to-printer');
const escpos = require('escpos');
escpos.Network = require('escpos-network');
const fs = require('fs');
const os = require('os');
const path = require('path');

// ------------- Dispatcher public -------------
async function dispatchPrintJob({ jobType, targetConf, payload }) {
  console.log(`🖨️ [Print] Envoi job ${jobType} vers ${targetConf.name || 'imprimante'} (type: ${targetConf.type})`);
  
  // Si c'est une imprimante virtuelle, simuler l'impression
  if (targetConf.type === 'virtual') {
    return simulateVirtualPrint(jobType, targetConf, payload);
  }
  
  if (targetConf.type === 'escpos') {
    if (jobType === 'ORDER_TICKET') {
      return printKitchenOrBarTicket(targetConf, payload);
    } else if (jobType === 'FINAL_RECEIPT') {
      return printReceiptEscpos(targetConf, payload);
    } else {
      return printKitchenOrBarTicket(targetConf, payload);
    }
  } else if (targetConf.type === 'system') {
    if (jobType === 'FINAL_RECEIPT') {
      return printFinalReceiptA4(targetConf, payload);
    } else {
      return printMiniJobA4(targetConf, payload);
    }
  }
  
  throw new Error(`Unknown targetConf.type: ${targetConf.type}`);
}

// ------------- Simulation d'impression virtuelle -------------
async function simulateVirtualPrint(jobType, targetConf, payload) {
  console.log(`📋 [Virtual Print] ${targetConf.name}`);
  console.log(`   Type de job: ${jobType}`);
  
  if (jobType === 'ORDER_TICKET') {
    console.log(`   Commande #${payload.order_id}`);
    console.log(`   Articles:`);
    (payload.items || []).forEach(item => {
      console.log(`     - ${item.name} x${item.qty}`);
      if (item.sauces?.length > 0) console.log(`       Sauces: ${item.sauces.join(', ')}`);
      if (item.notes) console.log(`       Notes: ${item.notes}`);
    });
  } else if (jobType === 'FINAL_RECEIPT') {
    const total = ((payload.total || 0) / 100).toFixed(3);
    const currency = payload.currency || 'TND';
    console.log(`   Reçu #${payload.order_id}`);
    console.log(`   Total: ${total} ${currency}`);
  }
  
  console.log(`✅ [Virtual Print] Job ${jobType} simulé avec succès sur ${targetConf.name}`);
  return Promise.resolve();
}

// ------------- ESC/POS (réseau) -------------
async function printKitchenOrBarTicket(targetConf, payload) {
  const device = new escpos.Network(targetConf.host, targetConf.port || 9100);
  const printer = new escpos.Printer(device, { width: 42 }); // ~42 colonnes

  return new Promise((resolve, reject) => {
    device.open((err) => {
      if (err) return reject(err);
      try {
        printer
          .encode('cp858')
          .align('ct').style('b').size(1, 1).text('TICKET COMMANDE')
          .style('normal').size(1, 1).align('lt')
          .text(`Order #${payload.order_id}`)
          .text('------------------------------');

        (payload.items || []).forEach(i => {
          printer.text(`${padRight(i.name, 24)} x${i.qty}`);
          if (i.notes) printer.text(`  → ${i.notes}`);
        });

        if (payload.notes) {
          printer.text('------------------------------');
          printer.text(`Notes: ${payload.notes}`);
        }

        printer.text('\n').cut().close();
        resolve();
      } catch (e) {
        try { printer.close(); } catch {}
        reject(e);
      }
    });
  });
}

async function printReceiptEscpos(targetConf, payload) {
  const device = new escpos.Network(targetConf.host, targetConf.port || 9100);
  const printer = new escpos.Printer(device, { width: 42 });

  return new Promise((resolve, reject) => {
    device.open((err) => {
      if (err) return reject(err);
      try {
        printer
          .encode('cp858')
          .align('ct').style('b').size(1, 1).text('REÇU')
          .style('normal').size(1, 1)
          .text(`N°: ${payload.receipt_number || ''}`)
          .text(`Order #${payload.order_id}`)
          .text('------------------------------')
          .align('lt');

        (payload.lines || []).forEach(l => {
          const lineTotal = ((l.qty || 0) * (l.unit_price_cents || 0)) / 100;
          const cur = payload.currency || 'TND';
          printer.text(`${padRight(l.name, 20)} x${l.qty} ${lineTotal.toFixed(3)} ${cur}`);
        });

        const total = ((payload.total || 0) / 100).toFixed(3);
        const cur = payload.currency || 'TND';
        printer
          .text('------------------------------')
          .align('rt').style('b')
          .text(`TOTAL: ${total} ${cur}`)
          .style('normal').align('lt')
          .text('\nMerci !')
          .cut().close();
        resolve();
      } catch (e) {
        try { printer.close(); } catch {}
        reject(e);
      }
    });
  });
}

// ------------- A4 / Système (PDF) -------------
async function printFinalReceiptA4(targetConf, payload) {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(renderReceiptHTML(payload)));

  const pdfBuffer = await win.webContents.printToPDF({});
  const filePath = path.join(os.tmpdir(), `receipt_${payload.receipt_number || payload.order_id}.pdf`);
  fs.writeFileSync(filePath, pdfBuffer);

  await printSystem(filePath, { printer: targetConf.deviceName, silent: true });
  win.destroy();
}

async function printMiniJobA4(targetConf, payload) {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(renderMiniHTML(payload)));
  const pdfBuffer = await win.webContents.printToPDF({});
  const filePath = path.join(os.tmpdir(), `job_${Date.now()}.pdf`);
  fs.writeFileSync(filePath, pdfBuffer);
  await printSystem(filePath, { printer: targetConf.deviceName, silent: true });
  win.destroy();
}

// ------------- Templates HTML -------------
function renderReceiptHTML(p) {
  const rows = (p.lines || []).map(l => {
    const total = ((l.qty || 0) * (l.unit_price_cents || 0)) / 100;
    const cur = p.currency || 'TND';
    return `<tr><td>${escape(l.name)}</td><td style="text-align:center">${l.qty}</td><td style="text-align:right">${total.toFixed(3)} ${cur}</td></tr>`;
  }).join('');
  const total = ((p.total || 0) / 100).toFixed(3);
  const cur = p.currency || 'TND';
  return `
<html><body style="font-family:Arial; padding:24px">
  <h2 style="text-align:center;margin:0">REÇU</h2>
  <div style="text-align:center">N° ${p.receipt_number || ''} — Commande #${p.order_id}</div>
  <hr/>
  <table style="width:100%;border-collapse:collapse">
    <thead><tr><th align="left">Article</th><th>Qté</th><th align="right">Total</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <hr/>
  <h3 style="text-align:right">TOTAL: ${total} ${cur}</h3>
  <p style="text-align:center">Merci pour votre visite</p>
</body></html>`;
}

function renderMiniHTML(p) {
  return `<html><body style="font-family:Arial;padding:24px"><pre>${escape(JSON.stringify(p, null, 2))}</pre></body></html>`;
}

// ------------- Utils -------------
function padRight(str, width) {
  str = (str || '').toString();
  if (str.length >= width) return str.slice(0, width);
  return str + ' '.repeat(width - str.length);
}
function escape(s) {
  return (s || '').toString()
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

module.exports = { dispatchPrintJob };