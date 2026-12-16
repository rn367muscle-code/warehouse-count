"use strict";

function setupIssues({ $, el, byPart, namespace, decimalQuantity, milli, difference, signed, tone, toast, copyTable, hasStock }) {
  const key = namespace + ":issues";
  const part = $("issuePart");
  const form = $("issueForm");
  const titles = ["料號", "發料量", "回料量", "盤盈盤損"];
  let data = { orders: [], index: 0 };
  let snapshot;
  const current = () => data.orders[data.index];

  function switchPage(issue) {
    $("issuePage").hidden = !issue;
    $("countPage").hidden = issue;
    $("countTab").setAttribute("aria-pressed", !issue);
    $("issueTab").setAttribute("aria-pressed", issue);
  }
  $("countTab").onclick = () => switchPage(false);
  $("issueTab").onclick = () => switchPage(true);

  function save() {
    try {
      if (localStorage.getItem(key) !== snapshot) {
        $("saveState").textContent = "供單已在其他視窗變更，尚未儲存。請先複製明細再重新整理。";
        return;
      }
      const next = JSON.stringify(data);
      localStorage.setItem(key, next);
      snapshot = next;
      $("saveState").textContent = "已自動儲存";
    } catch {
      $("saveState").textContent = "儲存失敗，請先匯出並檢查瀏覽器空間。";
    }
  }

  function validName(name, except) {
    if (!name || name.length > 80) return toast("請輸入 1 至 80 字的供單名稱或編號。");
    if (data.orders.some(order => order !== except && order.name === name)) return toast("已有相同名稱的供單。");
    return true;
  }
  $("newOrder").onsubmit = event => {
    event.preventDefault();
    const name = $("orderName").value.trim();
    if (!validName(name)) return;
    data.orders.unshift({ name, rows: [] });
    $("orderName").value = "";
    openOrder(0);
    part.focus();
  };
  $("renameOrder").onclick = () => {
    const order = current();
    const name = prompt("供單名稱或編號", order.name)?.trim();
    if (name == null || !validName(name, order)) return;
    order.name = name;
    $("outputName").textContent = name;
    $("orders").selectedOptions[0].textContent = name;
    save();
  };
  $("deleteOrder").onclick = () => {
    if (!confirm("確定刪除供單「" + current().name + "」及全部明細？")) return;
    data.orders.splice(data.index, 1);
    openOrder(0);
  };
  $("orders").onchange = () => openOrder($("orders").selectedIndex);

  function openOrder(index, persist = true) {
    data.index = index;
    if (persist) save();
    $("orders").replaceChildren(...data.orders.map(order => el("option", order.name)));
    if (!current()) $("orders").append(el("option", "尚無供單"));
    $("orders").selectedIndex = index;
    $("orders").disabled = $("renameOrder").disabled = $("deleteOrder").disabled = !current();
    $("orderDetail").hidden = !current();
    $("outputName").textContent = current()?.name ?? "";
    form.reset();
    lookup();
    renderRows();
  }

  function quantity(input) {
    const text = StockImport.normalize(input.value);
    return !text && !input.required ? null : decimalQuantity(text);
  }
  const invalid = "請輸入大於或等於 0 的數量，最多 3 位小數。";
  function lookup() {
    const code = StockImport.normalize(part.value);
    const bins = byPart.get(code);
    const actual = quantity($("issued"));
    let system = null;
    let text = "";
    if (bins) {
      system = Array.from(bins.values()).reduce((sum, bin) => sum + bin.units, 0) / 1000;
      text = "帳上 " + String(system);
      if (Number.isFinite(actual)) text += "　發料當下差異 " + signed(difference(actual, system));
    } else if (code) {
      text = (hasStock() ? "查無此料號" : "尚未匯入庫存清單");
    }
    $("balance").textContent = text;
    $("balance").className = code && !bins ? "loss" : "";
    return { part: code, system };
  }
  form.oninput = lookup;
  form.onsubmit = event => {
    event.preventDefault();
    const row = lookup();
    if (!row.part) return toast("請輸入料號。");
    row.actual = quantity($("issued"));
    row.plan = quantity($("planned"));
    row.returned = null;
    if (Number.isNaN(row.actual) || Number.isNaN(row.plan)) return toast(invalid);
    current().rows.push(row);
    save();
    renderRows();
    form.reset();
    lookup();
    part.focus();
  };

  function result(row) {
    if (row.returned == null || row.plan == null) return null;
    return (milli(row.plan) - (milli(row.actual) - milli(row.returned))) / 1000;
  }
  function renderRows() {
    const rows = current()?.rows || [];
    $("issueRows").replaceChildren();
    $("issueCount").textContent = rows.length + " 筆";
    for (const row of rows) {
      const line = el("div", null, "issueRow");
      const info = el("strong", row.part);
      info.append(el("small", row.system == null ? "查無帳上數" : "帳上 " + row.system));
      const delta = el("small");
      info.append(delta);
      const total = el("b");
      const note = el("div", null, "loss lossNote");
      function update() {
        delta.textContent = "發料差異 " + (row.system == null ? "—" : signed(difference(row.actual, row.system)));
        const value = result(row);
        total.textContent = value == null ? "—" : signed(value);
        total.className = value < 0 ? "loss" : "";
        note.textContent = row.returned > row.actual ? "回料量大於發料量，請核對。" : "";
        note.hidden = !note.textContent;
      }
      line.append(info);
      for (const [field, title] of [["actual", "實際發料量"], ["plan", "應發量"], ["returned", "回料量"]]) {
        const label = el("label", title);
        const input = el("input");
        input.inputMode = "decimal";
        input.required = field === "actual";
        input.value = row[field] ?? "";
        input.oninput = () => {
          const value = quantity(input);
          input.setCustomValidity(Number.isNaN(value) ? invalid : "");
          if (Number.isNaN(value)) return;
          row[field] = value;
          update();
          save();
          preview();
        };
        input.onblur = () => {
          if (!input.validity.valid) toast(invalid + "已還原原值。");
          input.value = row[field] ?? "";
          input.setCustomValidity("");
        };
        label.append(input);
        line.append(label);
      }
      const amount = el("div");
      amount.append(el("small", "盤盈盤損"), total);
      const remove = el("button", "移除", "plain danger");
      remove.onclick = () => {
        if (!confirm("確定移除「" + row.part + "」這筆明細？")) return;
        rows.splice(rows.indexOf(row), 1);
        save();
        renderRows();
      };
      line.append(amount, remove, note);
      update();
      $("issueRows").append(line);
    }
    preview();
  }

  function table() {
    return [titles, ...(current()?.rows || []).map(row => [row.part, row.actual, row.returned, result(row)])];
  }
  function preview() {
    const [head, ...rows] = table();
    const output = $("issueOutput").querySelector("table");
    output.tHead.replaceChildren();
    output.tBodies[0].replaceChildren();
    const header = output.tHead.insertRow();
    head.forEach(title => header.append(el("th", title)));
    for (const values of rows) {
      const tr = output.tBodies[0].insertRow();
      values.forEach(value => tr.append(el("td", value)));
      tr.lastChild.className = values[3] < 0 ? "loss" : "";
    }
    $("copyIssue").disabled = $("exportIssue").disabled = !rows.length;
  }
  $("copyIssue").onclick = () => copyTable(table());
  $("exportIssue").onclick = () => {
    try {
      const sheet = XLSX.utils.aoa_to_sheet(table());
      sheet["!cols"] = [26, 16, 16, 16].map(wch => ({ wch }));
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, "發料盤損");
      XLSX.writeFile(book, "發料盤損_" + current().name.replace(/[\\/:*?"<>|]/g, "_") + ".xlsx");
    } catch {
      toast("匯出失敗，請改用複製到剪貼簿");
    }
  };


  // ---- 供單匯出／匯入（手機與電腦之間用檔案同步）----
  const ORDER_FORMAT = "warehouse-count-issue-order";
  const ORDER_VERSION = 1;
  function syncMsg(text, error) {
    $("orderSyncMsg").textContent = text;
    $("orderSyncMsg").className = error ? "error" : "";
  }
  function orderPayload(order) {
    return {
      format: ORDER_FORMAT,
      version: ORDER_VERSION,
      exportedAt: new Date().toISOString(),
      order: {
        name: order.name,
        number: order.name,
        rows: order.rows.map(row => ({
          part: row.part,
          system: row.system ?? null,
          actual: row.actual,
          plan: row.plan ?? null,
          returned: row.returned ?? null
        }))
      }
    };
  }
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  $("exportOrder").onclick = async () => {
    const order = current();
    if (!order) return syncMsg("目前沒有供單可以匯出，請先新建或選擇供單。", true);
    const filename = "供單_" + order.name.replace(/[\\/:*?"<>|]/g, "_") + ".json";
    const blob = new Blob([JSON.stringify(orderPayload(order), null, 2)], { type: "application/json" });
    const file = typeof File === "function" ? new File([blob], filename, { type: "application/json" }) : null;
    let canShareFile = false;
    try { canShareFile = !!(file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })); } catch { canShareFile = false; }
    if (canShareFile) {
      try {
        await navigator.share({ files: [file], title: filename });
        syncMsg("已匯出供單「" + order.name + "」（" + order.rows.length + " 筆）。", false);
        return;
      } catch (error) {
        if (error && error.name === "AbortError") return syncMsg("已取消分享。", false);
      }
    }
    downloadBlob(blob, filename);
    syncMsg("已匯出供單「" + order.name + "」（" + order.rows.length + " 筆）：" + filename, false);
  };

  const badFile = "檔案格式錯誤：這不是本工具匯出的供單檔，或檔案已損壞。";
  function checkQty(value, allowNull) {
    if (value == null) return allowNull ? null : NaN;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return NaN;
    const units = milli(value);
    return Math.abs(units - value * 1000) < 1e-6 ? units / 1000 : NaN;
  }
  function parseOrderFile(text) {
    let obj;
    try { obj = JSON.parse(text); } catch { return { error: badFile }; }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { error: badFile };
    if (obj.format !== ORDER_FORMAT) return { error: badFile };
    if (obj.version !== ORDER_VERSION) return { error: "不支援的供單檔版本（" + String(obj.version) + "），請用相同版本的工具重新匯出。" };
    const src = obj.order;
    if (!src || typeof src !== "object") return { error: badFile };
    const number = typeof src.number === "string" ? src.number.trim() : "";
    const name = typeof src.name === "string" ? src.name.trim() : "";
    const id = number || name;
    if (!id || id.length > 80 || (name && name.length > 80)) return { error: "檔案格式錯誤：缺少供單名稱或編號，或名稱太長。" };
    if (!Array.isArray(src.rows)) return { error: "檔案格式錯誤：缺少供單明細。" };
    const rows = [];
    for (let i = 0; i < src.rows.length; i++) {
      const r = src.rows[i];
      const where = "第 " + (i + 1) + " 筆";
      if (!r || typeof r !== "object") return { error: "檔案格式錯誤：" + where + "明細不正確。" };
      const part = typeof r.part === "string" ? StockImport.normalize(r.part) : "";
      if (!part) return { error: "檔案格式錯誤：" + where + "缺少料號。" };
      const actual = checkQty(r.actual, false);
      const plan = checkQty(r.plan, true);
      const returned = checkQty(r.returned, true);
      const system = r.system == null ? null : (typeof r.system === "number" && Number.isFinite(r.system) ? r.system : NaN);
      if (Number.isNaN(actual)) return { error: "檔案格式錯誤：" + where + "的實際發料量不正確。" };
      if (Number.isNaN(plan)) return { error: "檔案格式錯誤：" + where + "的應發量不正確。" };
      if (Number.isNaN(returned)) return { error: "檔案格式錯誤：" + where + "的回料量不正確。" };
      if (Number.isNaN(system)) return { error: "檔案格式錯誤：" + where + "的帳上庫存數不正確。" };
      rows.push({ part, system, actual, plan, returned });
    }
    return { order: { name: name || id, number: id, rows } };
  }
  function askDuplicate(name) {
    return new Promise(resolve => {
      const dialog = $("dupDialog");
      $("dupText").textContent = "這個瀏覽器已經有供單「" + name + "」。要覆蓋原本的供單，還是另存一份？";
      const done = choice => {
        $("dupOverwrite").onclick = $("dupCopy").onclick = $("dupCancel").onclick = null;
        dialog.oncancel = null;
        if (dialog.open) dialog.close();
        resolve(choice);
      };
      $("dupOverwrite").onclick = () => done("overwrite");
      $("dupCopy").onclick = () => done("copy");
      $("dupCancel").onclick = () => done("cancel");
      dialog.oncancel = event => { event.preventDefault(); done("cancel"); };
      dialog.showModal();
    });
  }
  function copyName(base) {
    let name = (base + "（匯入）").slice(0, 80);
    for (let n = 2; data.orders.some(o => o.name === name); n++) name = (base + "（匯入 " + n + "）").slice(0, 80);
    return name;
  }
  async function importOrderText(text) {
    const parsed = parseOrderFile(text);
    if (parsed.error) { syncMsg(parsed.error, true); return; }
    const incoming = parsed.order;
    const index = data.orders.findIndex(o => o.name === incoming.number || o.name === incoming.name);
    let message;
    if (index >= 0) {
      const choice = await askDuplicate(data.orders[index].name);
      if (choice === "cancel") { syncMsg("已取消匯入，原本的供單沒有變更。", false); return; }
      if (choice === "overwrite") {
        data.orders[index] = { name: data.orders[index].name, rows: incoming.rows };
        openOrder(index);
        message = "已覆蓋供單「" + data.orders[index].name + "」（" + incoming.rows.length + " 筆）。";
      } else {
        const name = copyName(incoming.name);
        data.orders.unshift({ name, rows: incoming.rows });
        openOrder(0);
        message = "已另存為供單「" + name + "」（" + incoming.rows.length + " 筆）。";
      }
    } else {
      data.orders.unshift({ name: incoming.name, rows: incoming.rows });
      openOrder(0);
      message = "已匯入供單「" + incoming.name + "」（" + incoming.rows.length + " 筆）。";
    }
    switchPage(true);
    syncMsg(message + "帳上數沿用檔案裡發料當天的數字。", false);
  }
  $("importOrder").onclick = () => $("orderFile").click();
  $("orderFile").onchange = async () => {
    const file = $("orderFile").files[0];
    $("orderFile").value = "";
    if (!file) return;
    let text;
    try { text = await file.text(); } catch { return syncMsg("讀不到這個檔案，請重新選擇。", true); }
    await importOrderText(text.replace(/^\uFEFF/, ""));
  };

  try {
    snapshot = localStorage.getItem(key);
    if (snapshot) {
      const saved = JSON.parse(snapshot);
      if (!Array.isArray(saved.orders) || !saved.orders.every(order => Array.isArray(order.rows))) throw Error();
      data = saved;
    }
  } catch {
    snapshot = undefined;
    $("saveState").textContent = "無法讀取本機供單，請檢查瀏覽器儲存設定。";
  }
  openOrder(data.index, false);
  return {
    active: () => !$("issuePage").hidden,
    lookup,
    scan(code) {
      part.value = code;
      lookup();
      $("issued").focus();
    }
  };
}
