"use strict";

function setupIssues({ $, el, byPart, namespace, decimalQuantity, milli, signed, toast, copyTable, hasStock }) {
  const key = namespace + ":issues";
  const part = $("issuePart");
  const form = $("issueForm");
  const picker = $("returnOrders");
  let loaded;
  let data = { orders: [], index: 0, draft: [] };
  let snapshot;
  const current = () => data.orders[data.index];
  const unfinished = () => current() && !current().completed ? data.index :
    data.orders.findIndex(order => !order.completed);

  const pages = ["count", "issue", "return"];
  for (const page of pages) {
    $(page + "Tab").onclick = () => {
      $("saveState").hidden = page === "count";
      if (page === "issue" && $("issuePage").hidden) openOrder(unfinished(), false);
      if (page === "return") listCompleted();
      for (const id of pages) {
        $(id + "Page").hidden = id !== page;
        $(id + "Tab").setAttribute("aria-pressed", id === page);
      }
    };
  }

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
      $("saveState").textContent = "儲存失敗，請檢查瀏覽器空間。";
    }
  }

  function uniqueName(name) {
    if (data.orders.some(order => order.name === name)) {
      toast("已有相同名稱的供單。");
      return false;
    }
    return true;
  }

  function renderDraft() {
    $("finishSetup").disabled = !data.draft.length;
    $("numbers").replaceChildren();
    data.draft.forEach((number, index) => {
      const line = el("div", null, "issueBar");
      const remove = el("button", "移除", "plain danger");
      remove.onclick = () => {
        data.draft.splice(index, 1);
        renderDraft();
        save();
      };
      line.append(el("strong", number), remove);
      $("numbers").append(line);
    });
  }
  $("newOrder").onsubmit = event => {
    event.preventDefault();
    const value = $("orderName").value.trim();
    if (!value || value.length > 80) return toast("請輸入 1 至 80 字的供單號。");
    data.draft.push(value);
    $("orderName").value = "";
    renderDraft();
    save();
    $("orderName").focus();
  };
  $("finishSetup").onclick = () => {
    const name = data.draft.join(" + ");
    if (!name || !uniqueName(name)) return;
    data.orders.unshift({ name, numbers: data.draft, step: 2, rows: [], completed: false });
    data.draft = [];
    $("orderName").value = "";
    openOrder(0);
    part.focus();
  };
  $("newBatch").onclick = () => {
    openOrder(-1);
    $("orderName").focus();
  };

  function openOrder(index, persist = true) {
    data.index = index;
    if (persist) save();
    const order = current();
    $("orderDetail").hidden = !order;
    $("batchSetup").hidden = !!order;
    $("outputName").textContent = order?.name ?? "";
    form.reset();
    renderDraft();
    renderRows();
  }

  function lookup() {
    $("stockHint").textContent = hasStock() ? "帳數包含所有儲位，含空白儲位。" : "尚未匯入庫存清單，請先到盤點頁匯入。";
  }
  function register(value) {
    const code = StockImport.normalize(value);
    if (!code) return toast("請輸入料號。");
    const bins = byPart.get(code);
    const system = bins ? Array.from(bins.values()).reduce((sum, bin) => sum + bin.units, 0) / 1000 : null;
    const order = current();
    order.rows.push({ part: code, system, actual: null, plan: null, returned: null });
    order.completed = false;
    save();
    form.reset();
    renderRows();
    part.focus();
  }
  form.onsubmit = event => {
    event.preventDefault();
    register(part.value);
  };

  function progress() {
    const order = current();
    const rows = order?.rows ?? [];
    const done = rows.filter(row => row.actual != null).length;
    $("unfinishedPrompt").hidden = true;
    $("orderProgress").textContent = "已完成 " + done + " / " + rows.length + " 筆" +
      (order?.completed ? "，供單已完成" : "");
    $("finishOrderBtn").disabled = !rows.length || !!order?.completed;
    $("copyIssue").disabled = $("exportIssue").disabled = !rows.length;
    $("newBatch").hidden = !order?.completed;
  }
  $("finishOrderBtn").onclick = () => {
    const order = current();
    if (!order.rows.length) return;
    const pending = order.rows.filter(row => row.actual == null);
    if (pending.length) {
      $("unfinishedPrompt").textContent = "未完成：還有 " + pending.length +
        " 筆未填實發量，料號：" + pending.map(row => row.part).join("、");
      $("unfinishedPrompt").hidden = false;
      return;
    }
    order.completed = true;
    save();
    progress();
  };

  function quantityField(row, field, title, onChange = progress) {
    const label = el("label", title);
    const input = el("input");
    input.inputMode = "decimal";
    input.value = row[field] ?? "";
    input.oninput = () => {
      const text = StockImport.normalize(input.value);
      const value = text ? decimalQuantity(text) : null;
      const invalid = Number.isNaN(value);
      input.setCustomValidity(invalid ? "請輸入大於或等於 0 的數量，最多 3 位小數。" : "");
      if (invalid) return;
      row[field] = value;
      if (field === "actual" && value == null) current().completed = false;
      onChange();
      save();
    };
    input.onblur = () => {
      if (!input.validity.valid) toast(input.validationMessage + "已還原原值。");
      input.value = row[field] ?? "";
      input.setCustomValidity("");
    };
    label.append(input);
    return label;
  }
  function renderRows() {
    const rows = current()?.rows ?? [];
    $("issueRows").replaceChildren();
    progress();
    for (const row of rows) {
      const line = el("div", null, "issueRow");
      line.dataset.part = row.part;
      const header = el("div", null, "issueBar");
      const remove = el("button", "移除", "plain danger");
      remove.onclick = () => {
        if (!confirm("確定移除「" + row.part + "」這筆明細？")) return;
        rows.splice(rows.indexOf(row), 1);
        if (!rows.length) current().completed = false;
        save();
        renderRows();
      };
      header.append(el("strong", row.part), remove);
      const fields = el("div", null, "quantities");
      const system = el("div", "帳數");
      system.append(el("span", row.system ?? "查無此料號", row.system == null ? "balance loss" : "balance"));
      fields.append(system, quantityField(row, "plan", "應發量"), quantityField(row, "actual", "實發量"));
      line.append(header, fields);
      $("issueRows").append(line);
    }
  }

  function table() {
    return [["料號", "帳數", "應發量", "實發量"], ...current().rows.map(row => [row.part, row.system, row.plan, row.actual])];
  }
  $("copyIssue").onclick = () => copyTable(table());
  $("exportIssue").onclick = () => exportSheet(table(), "發料", "發料_" + current().name);

  function exportSheet(values, title, filename) {
    try {
      const sheet = XLSX.utils.aoa_to_sheet(values);
      sheet["!cols"] = [26, 16, 16, 16].map(wch => ({ wch }));
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, title);
      XLSX.writeFile(book, filename.replace(/[\\/:*?"<>|]/g, "_") + ".xlsx");
    } catch {
      toast("匯出失敗，請改用複製到剪貼簿");
    }
  }

  function listCompleted() {
    const orders = data.orders.filter(order => order.completed === true);
    picker.replaceChildren(...orders.map(order => new Option(order.name, order.name)));
    picker.hidden = !orders.length;
    $("returnMessage").textContent = orders.length ? "" : "尚無已完成的已發料工單，請先在發料頁完成供單。";
    if (orders.includes(loaded)) {
      picker.value = loaded.name;
      renderReturn();
    } else clearReturn();
  }
  function clearReturn() {
    loaded = null;
    $("returnDetail").hidden = $("returnOutput").hidden = true;
  }
  picker.onchange = clearReturn;
  $("loadReturn").onclick = () => {
    loaded = data.orders.find(order => order.completed === true && order.name === picker.value);
    if (loaded) renderReturn();
    else listCompleted();
  };

  function result(row) {
    if (row.actual == null || row.returned == null || row.plan == null) return null;
    return (milli(row.plan) - (milli(row.actual) - milli(row.returned))) / 1000;
  }
  function renderReturn() {
    $("returnDetail").hidden = $("returnOutput").hidden = false;
    $("returnName").textContent = loaded.name;
    $("returnRows").replaceChildren();
    for (const row of loaded.rows) {
      const line = el("div", null, "issueRow");
      line.dataset.part = row.part;
      const fields = el("div", null, "quantities");
      const system = el("div", "帳數");
      system.append(el("span", row.system ?? "查無此料號", "balance"));
      const actual = el("div", "實發量");
      actual.append(el("span", row.actual, "balance"));
      const amount = el("div", "盤盈盤損");
      const total = el("b");
      amount.append(total);
      const note = el("div", null, "loss lossNote");
      function update() {
        const value = result(row);
        total.textContent = value == null ? "—" : signed(value);
        total.className = value < 0 ? "loss" : "";
        note.textContent = row.returned > row.actual ? "回料量大於發料量，請核對。" : "";
        note.hidden = !note.textContent;
      }
      function changed() {
        update();
        preview();
      }
      fields.append(system, quantityField(row, "plan", "應發量", changed), actual,
        quantityField(row, "returned", "回料量", changed), amount);
      line.append(el("strong", row.part), fields, note);
      update();
      $("returnRows").append(line);
    }
    preview();
  }

  const titles = ["料號", "發料量", "回料量", "盤盈盤損"];
  function returnTable() {
    return [titles, ...loaded.rows.map(row => [row.part, row.actual, row.returned, result(row)])];
  }
  function preview() {
    const [head, ...rows] = returnTable();
    const output = $("returnOutput").querySelector("table");
    output.tHead.replaceChildren();
    output.tBodies[0].replaceChildren();
    const header = output.tHead.insertRow();
    head.forEach(title => header.append(el("th", title)));
    for (const values of rows) {
      const tr = output.tBodies[0].insertRow();
      values.forEach(value => tr.append(el("td", value)));
      tr.lastChild.className = values[3] < 0 ? "loss" : "";
    }
    $("copyReturn").disabled = $("exportReturn").disabled = !rows.length;
  }
  $("copyReturn").onclick = () => copyTable(returnTable());
  $("exportReturn").onclick = () => exportSheet(returnTable(), "回料盤損", "發料盤損_" + loaded.name);

  try {
    snapshot = localStorage.getItem(key);
    if (snapshot) {
      const saved = JSON.parse(snapshot);
      if (!Array.isArray(saved.orders) || !saved.orders.every(order => Array.isArray(order.rows))) throw Error();
      saved.draft ??= [];
      for (const order of saved.orders) {
        order.numbers ??= [order.name];
        order.step = 2;
      }
      data = saved;
    }
  } catch {
    snapshot = undefined;
    $("saveState").textContent = "無法讀取本機供單，請檢查瀏覽器儲存設定。";
  }
  lookup();
  openOrder(unfinished(), false);
  return {
    active: () => !$("issuePage").hidden,
    lookup,
    scan: register
  };
}
