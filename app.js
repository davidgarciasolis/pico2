let chart;
let activeRequest = 0;
let activeController = null;
let currentSeriesMode = "both";
let lastLoadedData = [];
let lastChartState = { labels: [], temperaturas: [], humedades: [] };

const API_URL = "https://api3.mueblesavenida.com/items/temperaturas";
const THEME_KEY = "pico2-dashboard-theme";
const MAX_TABLE_ROWS = 50;

const dateFormatter = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

const dateTimeFullFormatter = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const dateOnlyFormatter = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

document.addEventListener("DOMContentLoaded", () => {
  initTheme();

  const fechaDesdeInput = document.getElementById("fecha-desde");
  const fechaHastaInput = document.getElementById("fecha-hasta");
  const btnActualizar = document.getElementById("btn-actualizar");
  const btnExportar = document.getElementById("btn-exportar");
  const btnReintentar = document.getElementById("btn-reintentar");
  const btnTheme = document.getElementById("btn-theme");

  const { desde, hasta } = getRangoDias(7);
  fechaDesdeInput.value = desde;
  fechaHastaInput.value = hasta;

  btnActualizar.addEventListener("click", cargarDatos);
  btnReintentar.addEventListener("click", cargarDatos);
  btnExportar.addEventListener("click", exportarCSV);
  btnTheme.addEventListener("click", toggleTheme);

  fechaDesdeInput.addEventListener("change", () => {
    clearActivePreset();
    cargarDatos();
  });
  fechaHastaInput.addEventListener("change", () => {
    clearActivePreset();
    cargarDatos();
  });

  document.querySelectorAll(".preset-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const days = Number(chip.dataset.days);
      const range = getRangoDias(days);
      fechaDesdeInput.value = range.desde;
      fechaHastaInput.value = range.hasta;
      setActivePreset(days);
      cargarDatos();
    });
  });

  document.querySelectorAll(".segment-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentSeriesMode = btn.dataset.series;
      document.querySelectorAll(".segment-btn").forEach((item) => {
        item.classList.toggle("is-active", item === btn);
      });
      dibujarGrafica(
        lastChartState.labels,
        lastChartState.temperaturas,
        lastChartState.humedades,
      );
    });
  });

  cargarDatos();
});

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = saved || (prefersDark ? "dark" : "light");
  applyTheme(theme);
}

function toggleTheme() {
  const current = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  const next = current === "dark" ? "light" : "dark";
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
  if (lastChartState.labels.length) {
    dibujarGrafica(
      lastChartState.labels,
      lastChartState.temperaturas,
      lastChartState.humedades,
    );
  }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const icon = document.getElementById("theme-icon");
  if (icon) {
    icon.textContent = theme === "dark" ? "☀️" : "🌙";
  }
}

function setApiStatus(state, text) {
  const badge = document.getElementById("api-status-badge");
  const label = document.getElementById("api-status-text");
  if (!badge || !label) return;
  badge.dataset.state = state;
  label.textContent = text;
}

function setActivePreset(days) {
  document.querySelectorAll(".preset-chip").forEach((chip) => {
    chip.classList.toggle("is-active", Number(chip.dataset.days) === days);
  });
}

function clearActivePreset() {
  document.querySelectorAll(".preset-chip").forEach((chip) => {
    chip.classList.remove("is-active");
  });
}

function getRangoDias(days) {
  const hoy = new Date();
  const hasta = toLocalDateString(hoy);
  const desdeDate = new Date(hoy);
  desdeDate.setDate(desdeDate.getDate() - Math.max(0, days - 1));
  const desde = toLocalDateString(desdeDate);
  return { desde, hasta };
}

function toLocalDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseLocalDate(dateStr) {
  if (!dateStr) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return new Date(`${dateStr}T00:00:00`);
  }
  const date = new Date(dateStr);
  return Number.isNaN(date.getTime()) ? null : date;
}

function buildDateRangeParams(desde, hasta) {
  const params = new URLSearchParams();
  params.set("fields", "fecha,temperatura,humedad");
  params.set("sort", "fecha");
  params.set("limit", "1000");

  if (desde) {
    const start = new Date(`${desde}T00:00:00`);
    params.set("filter[fecha][_gte]", start.toISOString());
  }

  if (hasta) {
    const end = new Date(`${hasta}T23:59:59.999`);
    params.set("filter[fecha][_lte]", end.toISOString());
  }

  return params.toString();
}

async function cargarDatos() {
  const estado = document.getElementById("estado-carga");
  const ultimaActualizacion = document.getElementById("ultima-actualizacion");
  const fechaDesdeInput = document.getElementById("fecha-desde");
  const fechaHastaInput = document.getElementById("fecha-hasta");
  const btnActualizar = document.getElementById("btn-actualizar");
  const btnExportar = document.getElementById("btn-exportar");

  const fechaDesde = fechaDesdeInput.value;
  const fechaHasta = fechaHastaInput.value;

  if (fechaDesde && fechaHasta && fechaDesde > fechaHasta) {
    estado.textContent = "La fecha inicial no puede ser mayor que la fecha final.";
    setApiStatus("error", "Rango inválido");
    return;
  }

  if (activeController) {
    activeController.abort();
  }

  activeController = new AbortController();
  const requestId = ++activeRequest;

  setLoadingState(true, btnActualizar, fechaDesdeInput, fechaHastaInput);
  setApiStatus("loading", "Cargando datos...");
  estado.textContent = "Consultando registros...";
  ultimaActualizacion.textContent = "";
  toggleChartEmpty(false);

  try {
    const query = buildDateRangeParams(fechaDesde, fechaHasta);
    const res = await fetch(`${API_URL}?${query}`, { signal: activeController.signal });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const json = await res.json();

    if (requestId !== activeRequest) {
      return;
    }

    const datos = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
    const datosOrdenados = datos
      .filter((dato) => dato && (dato.fecha || dato.timestamp))
      .sort((a, b) => new Date(a.fecha || a.timestamp) - new Date(b.fecha || b.timestamp));

    const datosValidos = datosOrdenados.filter(
      (dato) =>
        tieneValorNumerico(dato.temperatura) || tieneValorNumerico(dato.humedad),
    );

    lastLoadedData = datosValidos;
    btnExportar.disabled = datosValidos.length === 0;

    if (!datosValidos.length) {
      lastChartState = { labels: [], temperaturas: [], humedades: [] };
      setApiStatus("empty", "Sin registros");
      estado.textContent = "No hay registros válidos en el rango seleccionado.";
      ultimaActualizacion.textContent = formatRangeLabel(fechaDesde, fechaHasta);
      actualizarResumen([], [], 0, fechaDesde, fechaHasta, null);
      dibujarGrafica([], [], []);
      renderizarTabla([]);
      toggleChartEmpty(
        true,
        "No hay datos en este rango",
        "Amplía el rango de fechas o selecciona otro filtro para ver mediciones.",
      );
      return;
    }

    const labels = datosValidos.map((dato) => formatChartLabel(dato.fecha || dato.timestamp));
    const temperaturas = datosValidos.map((dato) =>
      tieneValorNumerico(dato.temperatura) ? Number(dato.temperatura) : null,
    );
    const humedades = datosValidos.map((dato) =>
      tieneValorNumerico(dato.humedad) ? Number(dato.humedad) : null,
    );
    const ultimoDato = datosValidos[datosValidos.length - 1];

    lastChartState = { labels, temperaturas, humedades };

    setApiStatus("ok", "Conectado a la API");
    estado.textContent = `Mostrando ${datosValidos.length} registros entre ${formatDisplayRange(
      fechaDesde,
      fechaHasta,
    )}.`;
    ultimaActualizacion.textContent = `Última lectura: ${formatDateTime(
      ultimoDato.fecha || ultimoDato.timestamp,
      dateTimeFullFormatter,
    )}`;

    actualizarResumen(
      temperaturas,
      humedades,
      datosValidos.length,
      fechaDesde,
      fechaHasta,
      ultimoDato,
    );
    dibujarGrafica(labels, temperaturas, humedades);
    renderizarTabla(datosValidos);
  } catch (err) {
    if (err.name === "AbortError") {
      return;
    }

    console.error("Error cargando datos:", err);
    lastLoadedData = [];
    lastChartState = { labels: [], temperaturas: [], humedades: [] };
    btnExportar.disabled = true;

    setApiStatus("error", "Error de conexión");
    estado.textContent = "Error al obtener datos de la API.";
    ultimaActualizacion.textContent = "No se pudo actualizar la vista.";
    actualizarResumen([], [], 0, fechaDesde, fechaHasta, null);
    dibujarGrafica([], [], []);
    renderizarTabla([]);
    toggleChartEmpty(
      true,
      "No se pudo conectar con la API",
      "Comprueba tu conexión a internet o vuelve a intentarlo en unos segundos.",
    );
  } finally {
    if (requestId === activeRequest) {
      setLoadingState(false, btnActualizar, fechaDesdeInput, fechaHastaInput);
    }
  }
}

function setLoadingState(isLoading, button, ...inputs) {
  button.disabled = isLoading;
  button.textContent = isLoading ? "Actualizando..." : "Actualizar datos";
  inputs.forEach((input) => {
    input.disabled = isLoading;
  });
}

function toggleChartEmpty(visible, title = "", description = "") {
  const emptyEl = document.getElementById("chart-empty");
  const titleEl = document.getElementById("chart-empty-title");
  const descEl = document.getElementById("chart-empty-desc");
  if (!emptyEl) return;

  emptyEl.hidden = !visible;
  if (title && titleEl) titleEl.textContent = title;
  if (description && descEl) descEl.textContent = description;
}

function getCssVar(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function dibujarGrafica(labels, temperaturas, humedades) {
  const canvas = document.getElementById("grafica");
  const ctx = canvas.getContext("2d");

  if (chart) {
    chart.destroy();
  }

  if (!labels.length) {
    chart = null;
    return;
  }

  const gridColor = getCssVar("--chart-grid", "rgba(148, 163, 184, 0.2)");
  const tickColor = getCssVar("--chart-tick", "#475569");
  const accentColor = getCssVar("--accent", "#ea580c");
  const humColor = getCssVar("--hum", "#0284c7");
  const tooltipBg = getCssVar("--tooltip-bg", "rgba(15, 23, 42, 0.96)");
  const tooltipText = getCssVar("--tooltip-text", "#f8fafc");

  const temperaturaGradient = ctx.createLinearGradient(0, 0, 0, canvas.height || 360);
  temperaturaGradient.addColorStop(0, "rgba(234, 88, 12, 0.28)");
  temperaturaGradient.addColorStop(1, "rgba(234, 88, 12, 0.02)");

  const humedadGradient = ctx.createLinearGradient(0, 0, 0, canvas.height || 360);
  humedadGradient.addColorStop(0, "rgba(2, 132, 199, 0.22)");
  humedadGradient.addColorStop(1, "rgba(2, 132, 199, 0.01)");

  const showTemp = currentSeriesMode === "both" || currentSeriesMode === "temp";
  const showHum = currentSeriesMode === "both" || currentSeriesMode === "hum";
  const datasets = [];

  if (showTemp) {
    datasets.push({
      label: "Temperatura (°C)",
      data: temperaturas,
      yAxisID: "temperatura",
      borderColor: accentColor,
      backgroundColor: temperaturaGradient,
      tension: 0.32,
      fill: true,
      borderWidth: 2.8,
      pointRadius: labels.length > 120 ? 0 : 2.5,
      pointHoverRadius: 5,
      pointBackgroundColor: "#ffffff",
      pointBorderColor: accentColor,
      pointHoverBorderWidth: 3,
      spanGaps: true,
    });
  }

  if (showHum) {
    datasets.push({
      label: "Humedad (%)",
      data: humedades,
      yAxisID: "humedad",
      borderColor: humColor,
      backgroundColor: currentSeriesMode === "hum" ? humedadGradient : "transparent",
      tension: 0.32,
      fill: currentSeriesMode === "hum",
      borderWidth: 2.8,
      pointRadius: labels.length > 120 ? 0 : 2.5,
      pointHoverRadius: 5,
      pointBackgroundColor: "#ffffff",
      pointBorderColor: humColor,
      pointHoverBorderWidth: 3,
      spanGaps: true,
    });
  }

  const scales = {
    x: {
      grid: { display: false },
      ticks: {
        color: tickColor,
        maxRotation: 0,
        autoSkip: true,
        maxTicksLimit: 7,
      },
    },
  };

  if (showTemp) {
    scales.temperatura = {
      type: "linear",
      position: "left",
      grid: { color: gridColor },
      ticks: {
        color: tickColor,
        padding: 8,
        callback: (value) => `${value} °C`,
      },
    };
  }

  if (showHum) {
    scales.humedad = {
      type: "linear",
      position: showTemp ? "right" : "left",
      min: 0,
      max: 100,
      grid: {
        color: gridColor,
        drawOnChartArea: !showTemp,
      },
      ticks: {
        color: humColor,
        padding: 8,
        callback: (value) => `${value} %`,
      },
    };
  }

  chart = new Chart(ctx, {
    type: "line",
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        intersect: false,
      },
      plugins: {
        legend: {
          display: true,
          position: "top",
          labels: {
            boxWidth: 10,
            usePointStyle: true,
            color: tickColor,
            font: { family: "Manrope, system-ui, sans-serif", weight: "600" },
          },
        },
        tooltip: {
          backgroundColor: tooltipBg,
          borderColor: "rgba(148, 163, 184, 0.24)",
          borderWidth: 1,
          titleColor: tooltipText,
          bodyColor: tooltipText,
          padding: 12,
          cornerRadius: 10,
          callbacks: {
            label(context) {
              const val = context.parsed.y;
              if (!Number.isFinite(val)) return `${context.dataset.label}: --`;
              if (context.dataset.yAxisID === "temperatura") {
                return ` Temperatura: ${val.toFixed(1)} °C`;
              }
              return ` Humedad: ${val.toFixed(1)} %`;
            },
          },
        },
      },
      scales,
    },
  });
}

function actualizarResumen(
  temperaturas,
  humedades,
  totalRegistros,
  fechaDesde,
  fechaHasta,
  ultimoDato,
) {
  const tempActualEl = document.getElementById("metric-temp-actual");
  const humActualEl = document.getElementById("metric-hum-actual");
  const tempMediaEl = document.getElementById("metric-temperatura-media");
  const humMediaEl = document.getElementById("metric-humedad-media");
  const rangoTempEl = document.getElementById("metric-rango");
  const rangoHumEl = document.getElementById("metric-rango-hum");
  const registrosEl = document.getElementById("metric-registros");
  const rangoFechasEl = document.getElementById("metric-rango-fechas");

  const tempsValidas = temperaturas.filter(Number.isFinite);
  const humsValidas = humedades.filter(Number.isFinite);

  registrosEl.textContent = String(totalRegistros);
  rangoFechasEl.textContent = formatRangeLabel(fechaDesde, fechaHasta);

  if (!totalRegistros || !ultimoDato) {
    tempActualEl.textContent = "--";
    humActualEl.textContent = "--";
    tempMediaEl.textContent = "Media: --";
    humMediaEl.textContent = "Media: --";
    rangoTempEl.textContent = "--";
    rangoHumEl.textContent = "Humedad: --";
    return;
  }

  tempActualEl.textContent = tieneValorNumerico(ultimoDato.temperatura)
    ? `${Number(ultimoDato.temperatura).toFixed(1)} °C`
    : "--";
  humActualEl.textContent = tieneValorNumerico(ultimoDato.humedad)
    ? `${Number(ultimoDato.humedad).toFixed(1)} %`
    : "--";

  const mediaTemp = calcularMedia(tempsValidas);
  const mediaHum = calcularMedia(humsValidas);

  tempMediaEl.textContent = Number.isFinite(mediaTemp)
    ? `Media: ${mediaTemp.toFixed(1)} °C`
    : "Media: --";
  humMediaEl.textContent = Number.isFinite(mediaHum)
    ? `Media: ${mediaHum.toFixed(1)} %`
    : "Media: --";

  if (tempsValidas.length) {
    const minT = Math.min(...tempsValidas);
    const maxT = Math.max(...tempsValidas);
    rangoTempEl.textContent = `${minT.toFixed(1)} – ${maxT.toFixed(1)} °C`;
  } else {
    rangoTempEl.textContent = "--";
  }

  if (humsValidas.length) {
    const minH = Math.min(...humsValidas);
    const maxH = Math.max(...humsValidas);
    rangoHumEl.textContent = `Humedad: ${minH.toFixed(1)} – ${maxH.toFixed(1)} %`;
  } else {
    rangoHumEl.textContent = "Humedad: --";
  }
}

function renderizarTabla(datos) {
  const tbody = document.getElementById("tabla-lecturas");
  const note = document.getElementById("table-note");
  if (!tbody) return;

  if (!datos.length) {
    tbody.innerHTML =
      '<tr><td colspan="3" class="table-empty">No hay lecturas para mostrar.</td></tr>';
    if (note) note.textContent = "Sin registros en el rango seleccionado.";
    return;
  }

  const recientes = datos.slice(-MAX_TABLE_ROWS).reverse();
  if (note) {
    note.textContent =
      datos.length > MAX_TABLE_ROWS
        ? `Mostrando las ${MAX_TABLE_ROWS} más recientes de ${datos.length}.`
        : `Mostrando ${datos.length} lectura${datos.length === 1 ? "" : "s"}.`;
  }

  tbody.innerHTML = recientes
    .map((dato) => {
      const fechaTxt = formatDateTime(dato.fecha || dato.timestamp, dateTimeFullFormatter);
      const tempHtml = tieneValorNumerico(dato.temperatura)
        ? `<span class="temp-pill">${Number(dato.temperatura).toFixed(1)} °C</span>`
        : "--";

      let humHtml = "--";
      if (tieneValorNumerico(dato.humedad)) {
        const hum = Math.max(0, Math.min(100, Number(dato.humedad)));
        humHtml = `<div class="hum-cell"><span>${hum.toFixed(1)} %</span><span class="hum-bar" aria-hidden="true"><span class="hum-bar-fill" style="width:${hum}%"></span></span></div>`;
      }

      return `<tr><td>${fechaTxt}</td><td>${tempHtml}</td><td>${humHtml}</td></tr>`;
    })
    .join("");
}

function exportarCSV() {
  if (!lastLoadedData.length) return;

  const header = "fecha,temperatura_c,humedad_pct";
  const rows = lastLoadedData.map((dato) => {
    const fecha = dato.fecha || dato.timestamp || "";
    const temp = tieneValorNumerico(dato.temperatura) ? Number(dato.temperatura).toFixed(2) : "";
    const hum = tieneValorNumerico(dato.humedad) ? Number(dato.humedad).toFixed(1) : "";
    return `"${String(fecha).replace(/"/g, '""')}",${temp},${hum}`;
  });

  const csv = [header, ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const desde = document.getElementById("fecha-desde").value || "inicio";
  const hasta = document.getElementById("fecha-hasta").value || "fin";
  const link = document.createElement("a");
  link.href = url;
  link.download = `temperaturas_${desde}_${hasta}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function calcularMedia(valores) {
  if (!valores.length) return null;
  return valores.reduce((acc, value) => acc + value, 0) / valores.length;
}

function tieneValorNumerico(valor) {
  return valor !== null && valor !== "" && valor !== undefined && Number.isFinite(Number(valor));
}

function formatRangeLabel(desde, hasta) {
  if (desde && hasta) return `${desde} → ${hasta}`;
  if (desde) return `Desde ${desde}`;
  if (hasta) return `Hasta ${hasta}`;
  return "Sin rango";
}

function formatDisplayRange(desde, hasta) {
  const desdeFmt = desde ? formatDateTime(desde, dateOnlyFormatter) : "";
  const hastaFmt = hasta ? formatDateTime(hasta, dateOnlyFormatter) : "";
  if (desdeFmt && hastaFmt) return `${desdeFmt} y ${hastaFmt}`;
  if (desdeFmt) return `desde ${desdeFmt}`;
  if (hastaFmt) return `hasta ${hastaFmt}`;
  return "sin rango";
}

function formatChartLabel(value) {
  return formatDateTime(value, dateFormatter);
}

function formatDateTime(value, formatter = dateOnlyFormatter) {
  const date = parseLocalDate(value);
  if (!date) {
    return "Fecha no disponible";
  }
  return formatter.format(date);
}
