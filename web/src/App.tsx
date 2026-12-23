// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { AplicacionProvider } from './context/AplicacionContext'
import ProtectedRoute from './components/ProtectedRoute'
import RoleRoute from './components/RoleRoute'
import Layout from './components/Layout'
import Login from './pages/Login'
import DashboardRequerimientos from './pages/DashboardRequerimientos'
import DashboardAnalistas from './pages/DashboardAnalistas'
import DashboardDesarrolladores from './pages/DashboardDesarrolladores'
import AdminAplicaciones from './pages/AdminAplicaciones'
import Usuarios from './pages/Usuarios'
import Requerimientos from './pages/Requerimientos'
import RequerimientoDetalle from './pages/RequerimientoDetalle'
import RequerimientoNuevo from './pages/RequerimientoNuevo'
import Personas from './pages/Personas'
import Asignaciones from './pages/Asignaciones'
import Capacidades from './pages/Capacidades'
import PlanesAccion from './pages/PlanesAccion'
import ControlHorasFacturable from './pages/ControlHorasFacturable'
import Roadmap from './pages/Roadmap'
import Estimaciones from './pages/Estimaciones'
import AzureDevOps from './pages/AzureDevOps'
import EsquemaAzure from './pages/EsquemaAzure'
import Configuracion from './pages/Configuracion'
import EntregasActas from './pages/EntregasActas'
import Predictivos from './pages/Predictivos'
import BacklogFuturo from './pages/BacklogFuturo'
import RequerimientosDetalleANS from './pages/RequerimientosDetalleANS'
import DashboardEstados from './pages/DashboardEstados'
import DashboardSquad from './pages/DashboardSquad'
import DashboardSoporte from './pages/DashboardSoporte'
import AdminEndpoints from './pages/AdminEndpoints'
import Importacion from './pages/Importacion'
import FacturacionGeneral from './pages/FacturacionGeneral'
import FacturacionAnsDescontados from './pages/FacturacionAnsDescontados'
import FacturacionValoresProyecto from './pages/FacturacionValoresProyecto'
import SoporteSolicitudesFabrica from './pages/SoporteSolicitudesFabrica'
import SoporteDetalleANS from './pages/SoporteDetalleANS'
import SoporteGarantiasWO from './pages/SoporteGarantiasWO'
import SoporteWOFacturadas from './pages/SoporteWOFacturadas'
import SoporteWOReemplazos from './pages/SoporteWOReemplazos'
import UsoPersonas from './pages/UsoPersonas'
import ObservadorNavegacion from './analitica/ObservadorNavegacion'

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <AuthProvider>
        <AplicacionProvider>
          <ObservadorNavegacion />
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="/dashboard" replace />} />
              <Route path="dashboard" element={<RoleRoute permiso="dashboard.ver"><DashboardRequerimientos /></RoleRoute>} />
              <Route path="dashboard-analistas" element={<RoleRoute permiso="dashboard.analistas.ver"><DashboardAnalistas /></RoleRoute>} />
              <Route path="dashboard-desarrolladores" element={<RoleRoute permiso="dashboard.desarrolladores.ver"><DashboardDesarrolladores /></RoleRoute>} />
              <Route path="dashboard-estados" element={<RoleRoute permiso="dashboard.estados.ver"><DashboardEstados /></RoleRoute>} />
              <Route path="dashboard-backlog" element={<RoleRoute permiso="dashboard.squad.ver"><DashboardSquad /></RoleRoute>} />
              <Route path="dashboard-soporte" element={<RoleRoute permiso="dashboard.soporte.ver"><DashboardSoporte /></RoleRoute>} />
              <Route path="dashboard-squad" element={<Navigate to="/dashboard-backlog" replace />} />
              <Route path="requerimientos" element={<RoleRoute permiso="requerimientos.ver"><Requerimientos /></RoleRoute>} />
              <Route path="requerimientos/detalle-ans" element={<RoleRoute permiso="requerimientos.ver"><RequerimientosDetalleANS /></RoleRoute>} />
              <Route path="requerimientos/nuevo" element={<RoleRoute permiso="requerimientos.crear"><RequerimientoNuevo /></RoleRoute>} />
              <Route path="requerimientos/:reqId" element={<RoleRoute permiso="requerimientos.ver"><RequerimientoDetalle /></RoleRoute>} />
              <Route path="entregas-actas" element={<RoleRoute permiso="entregas_actas.ver"><EntregasActas /></RoleRoute>} />
              <Route path="predictivos" element={<RoleRoute permiso="predictivos.ver"><Predictivos /></RoleRoute>} />
              <Route path="backlog-futuro" element={<RoleRoute permiso="backlog_futuro.ver"><BacklogFuturo /></RoleRoute>} />
              <Route path="tarifas" element={<Navigate to="/configuracion" replace />} />
              <Route path="personas" element={<RoleRoute permiso="personas.ver"><Personas /></RoleRoute>} />
              <Route path="categorias" element={<Navigate to="/configuracion" replace />} />
              <Route path="asignaciones" element={<RoleRoute permiso="asignaciones.ver"><Asignaciones /></RoleRoute>} />
              <Route path="capacidades" element={<RoleRoute permiso="capacidades.ver"><Capacidades /></RoleRoute>} />
              <Route path="planes-accion" element={<RoleRoute permiso="planes_accion.ver"><PlanesAccion /></RoleRoute>} />
              <Route path="control-horas-facturable" element={<RoleRoute permiso="control_horas_facturable.ver"><ControlHorasFacturable /></RoleRoute>} />
              <Route path="roadmap" element={<RoleRoute permiso="roadmap.ver"><Roadmap /></RoleRoute>} />
              <Route path="estimaciones" element={<RoleRoute permiso="estimaciones.ver"><Estimaciones /></RoleRoute>} />
              <Route path="azure-devops" element={<RoleRoute permiso="azure_devops.ver"><AzureDevOps /></RoleRoute>} />
              <Route path="configuracion" element={<RoleRoute permiso="admin.configuracion.ver"><Configuracion /></RoleRoute>} />
              <Route
                path="admin/aplicaciones"
                element={<RoleRoute permiso="aplicaciones.ver"><AdminAplicaciones /></RoleRoute>}
              />
              <Route path="admin/usuarios" element={<RoleRoute permiso="admin.usuarios.ver"><Usuarios /></RoleRoute>} />
              <Route path="admin/uso-personas" element={<RoleRoute permiso="admin.auditoria.ver"><UsoPersonas /></RoleRoute>} />
              <Route
                path="admin/endpoints"
                element={<RoleRoute permiso="admin.endpoints.ver"><AdminEndpoints /></RoleRoute>}
              />
              <Route
                path="admin/esquema-azure"
                element={<RoleRoute permiso="azure_devops.ver"><EsquemaAzure /></RoleRoute>}
              />
              <Route
                path="admin/importacion"
                element={<RoleRoute permiso="admin.importacion.ver"><Importacion /></RoleRoute>}
              />
              <Route path="facturacion/general" element={<RoleRoute permiso="facturacion.general.ver"><FacturacionGeneral /></RoleRoute>} />
              <Route path="facturacion/ans-descontados" element={<RoleRoute permiso="facturacion.ans_descontados.ver"><FacturacionAnsDescontados /></RoleRoute>} />
              <Route path="facturacion/valores-proyecto" element={<RoleRoute permiso="facturacion.valores_proyecto.ver"><FacturacionValoresProyecto /></RoleRoute>} />
              <Route path="soporte/solicitudes-fabrica" element={<RoleRoute permiso="soporte.solicitudes_fabrica.ver"><SoporteSolicitudesFabrica /></RoleRoute>} />
              <Route path="soporte/detalle-ans" element={<RoleRoute permiso="soporte.solicitudes_fabrica.ver"><SoporteDetalleANS /></RoleRoute>} />
              <Route path="soporte/garantias-wo" element={<RoleRoute permiso="soporte.solicitudes_fabrica.ver"><SoporteGarantiasWO /></RoleRoute>} />
              <Route path="soporte/wo-facturadas" element={<RoleRoute permiso="soporte.wo_facturadas.ver"><SoporteWOFacturadas /></RoleRoute>} />
              <Route path="soporte/wo-reemplazos" element={<RoleRoute permiso="soporte.wo_reemplazos.ver"><SoporteWOReemplazos /></RoleRoute>} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AplicacionProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
