-- Registro de las simulaciones de caída (Monitoreo de servicios y servidores) para el reporte de
-- caídas en Excel, junto con las caídas reales de Monitoreo.
-- Idempotente: se puede ejecutar varias veces sobre una base existente (scripts/actualizar-bd.js).

-- Una simulación: el servidor que se simuló, quién y cuándo empezó y terminó
CREATE TABLE IF NOT EXISTS inventory.simulations (
  id BIGSERIAL PRIMARY KEY,
  server_id BIGINT NOT NULL REFERENCES inventory.servers(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  created_by VARCHAR(120),
  CONSTRAINT chk_simulation_fin CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE INDEX IF NOT EXISTS idx_simulations_started ON inventory.simulations (started_at);

-- Cada servidor que cae en esa simulación y por qué:
--   SIMULADO  el servidor elegido
--   HOST      máquina virtual que cae con su host
--   ARRASTRE  cae porque el servidor caused_by lo arrastra («si cae, también se caen»)
--   SERVICIO  su servicio deja de funcionar
CREATE TABLE IF NOT EXISTS inventory.simulation_falls (
  simulation_id BIGINT NOT NULL REFERENCES inventory.simulations(id) ON DELETE CASCADE,
  server_id BIGINT NOT NULL REFERENCES inventory.servers(id) ON DELETE CASCADE,
  reason VARCHAR(20) NOT NULL,
  caused_by BIGINT,
  PRIMARY KEY (simulation_id, server_id),
  CONSTRAINT chk_simulation_fall_reason CHECK (reason IN ('SIMULADO', 'HOST', 'ARRASTRE', 'SERVICIO'))
);
