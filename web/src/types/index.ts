// Copyright (c) 2026 Jose Danilo Camacho A. / Tecno-Insights S.A.S.
// SPDX-License-Identifier: MIT

export type RolUsuario = string

export interface Rol {
  id: string
  clave: string
  nombre: string
  descripcion: string
  activo: boolean
  es_sistema: boolean
  permisos: string[]
}

export interface Usuario {
  id: string
  id_analitico?: string | null
  nombre: string
  email: string
  rol: RolUsuario
  rol_id?: string | null
  rol_nombre?: string | null
  activo: boolean
  aplicaciones_codigos: string[]
  permisos: string[]
}

export interface Aplicacion {
  id: string
  codigo: string
  nombre: string
  descripcion: string
  iteraciones: string
  activa: boolean
  creada_por: string | null
}

export interface TokenResponse {
  access_token: string
  token_type: string
  usuario: Usuario
}

// --- Dominio de liquidación ---

export interface Solicitud {
  codigo_sc: string
  fecha_solicitud: string | null
  tipo_costo: string | null
  tecnologia: string | null
  estado: string | null
  aplicativo_id: string | null
  squad_id: string | null
  lt_hitss_id: string | null
  lt_epm_id: string | null
  scrum_id: string | null
  analista_requerimientos_id?: string | null
  tarifa_id: string | null
  anio_tarifa: number | null
}

export interface Squad {
  id: string
  nombre: string
  lt_hitss_id: string | null
  activo: boolean
}

export interface Facturacion {
  mes_facturacion: string | null
  estado: string | null
  fecha_aprobacion_factura: string | null
  valor_facturado: number | null
}

export interface Entrega {
  numero: number
  horas: number | null
  porcentaje: number | null
  fecha_comprometida: string | null
  fecha_recepcion: string | null
  fecha_cargue: string | null
  fecha_aprobacion: string | null
  fecha_ejecucion: string | null
  estado: string | null
  observaciones: string | null
  observaciones_hitss: string | null
  tipificacion: 'HITSS' | 'EPM' | null
  mes_aprobacion: string | null
  ans_entrega: string | null
  se_levanto_ans?: boolean | null
  observaciones_ans?: string | null
  garantia: boolean
  numero_garantia: number | null
  /** Trabajo que no se cobra: la liquidación y la facturación lo valoran en 0. */
  no_facturable?: boolean
  facturacion?: Facturacion | null
}

/** Registro del historial de seguimiento EPM. */
export interface SeguimientoEpm {
  id: string
  fecha: string
  usuario: string
  texto: string
}

/** Registro de horas comprometidas para el siguiente año de un requerimiento. */
export interface EntregaSiguienteAnio {
  id: string
  horas: string | number
  fecha_entrega_comprometida: string | null
  fecha_real_entrega: string | null
  /** Mes (1–12) en que no se trabajarán estas horas; null = sin definir. */
  mes_no_trabajo?: number | null
  creado_en?: string
}

export interface Requerimiento {
  id: string
  aplicacion_id: string
  codigo_req: string
  nombre: string | null
  estado: string
  solicitud: Solicitud
  horas_estimadas_inicialmente?: number | null
  total_horas_estimadas: number | null
  /** Lista de registros de horas del siguiente año (reemplaza a los campos legacy). */
  entregas_siguiente_anio?: EntregaSiguienteAnio[]
  /** Legacy: valor único previo a la lista; se muestra como "registro anterior". */
  horas_siguiente_anio?: string | number | null
  fecha_entrega_comprometida_siguiente_anio?: string | null
  fecha_real_entrega_siguiente_anio?: string | null
  fecha_real_entrega_estimacion: string | null
  ans_estimacion: string | null
  se_levanto_ans?: boolean | null
  observaciones_ans?: string | null
  fecha_solicitud_acta: string | null
  fecha_limite: string | null
  ans_acta: string | null
  seguimiento: string | null
  /** Espejo (solo lectura) del último texto de `seguimientos_epm`. */
  seguimiento_epm: string | null
  /** Categorías de Seguimiento Hitss (catálogo de Configuración; puede incluir "Otra"). */
  categorias_seguimiento?: string[]
  /** Texto de "¿Cuál?" cuando se elige la categoría "Otra". */
  categoria_otra?: string | null
  /** Historial de seguimiento EPM, en orden de inserción. */
  seguimientos_epm?: SeguimientoEpm[]
  tipificacion: 'HITSS' | 'EPM' | null
  acta_trabajo: string | null
  id_azure_hitss: number | null
  monto_pactado: number | null
  cantidad_entregas: number
  /** Marca de última modificación; se reenvía al guardar para detectar ediciones concurrentes. */
  actualizado_en?: string | null
  categoria_id: string | null
  developers_asignados: string[]
  fecha_inicio: string | null
  fecha_fin: string | null
  entregas: Entrega[]
}

/** Respuesta de `/requerimientos?resumen=true`: igual que `Requerimiento` pero sin `entregas`. */
export type RequerimientoResumen = Omit<Requerimiento, 'entregas'>

export interface Tarifa {
  id: string
  anio: number
  valor_hora: number
  ramificacion: string | null
}

export interface Festivo {
  id: string
  fecha: string
  descripcion: string | null
}

export interface Acta {
  id: string
  codigo: string
  fecha: string | null
  direccion: string | null
  total_horas: number | null
  total_valor: number | null
}

export interface Orden {
  id: string
  numero: string
  vigencia: string | null
  monto: number | null
}

export interface LiquidacionEntrega {
  numero: number
  valor?: number
  no_facturable?: boolean
  error?: string
}

export interface Liquidacion {
  codigo_req: string
  total: number
  entregas: LiquidacionEntrega[]
}

// --- Dominio de carga de trabajo ---

export interface Persona {
  id: string
  nombre: string
  email: string | null
  email_alternativo?: string | null
  cedula?: string | null
  codigo_empleado?: string | null
  rol_operativo: string
  tipo_contratacion?: string | null
  activo: boolean
  /** Registro: cuándo se desactivó (solo lectura). */
  fecha_desactivacion?: string | null
  /** Efecto: desde cuándo rige la desactivación. */
  fecha_efecto_desactivacion?: string | null
  /** Derivado: nombres de los squads vigentes hoy (se gestionan por membresías). */
  squads: string[]
  /** Todas las membresías (vigentes y cerradas). Puede faltar en respuestas viejas. */
  squads_detalle?: SquadDetalle[]
  es_lider_tecnico?: boolean
  permite_sobrecarga?: boolean
  usuario_id?: string | null
  valor_persona?: number
  valor_perifericos?: number
}

/** Pertenencia de una persona a un squad durante `[desde, hasta)` (ADR-0010). */
/** Membresía resumida dentro de `Persona.squads_detalle`. */
export interface SquadDetalle {
  /** Nombre del squad. */
  squad: string
  /** Código de la aplicación del squad. */
  squad_id: string
  /** Vigente hoy. */
  activo: boolean
  /** null = desde el inicio del proyecto. */
  desde: string | null
  /** Último día activo (incluido); null = abierta. */
  hasta: string | null
}

export interface Membresia {
  id: string
  persona_id: string
  /** Código de la aplicación del squad. */
  squad_id: string
  aplicacion_id: string
  /** null = desde el inicio del proyecto. */
  desde: string | null
  /** Último día activo (incluido); null = abierta. */
  hasta: string | null
  activo: boolean
  fecha_desactivacion?: string | null
  fecha_efecto_desactivacion?: string | null
  cerrada_por_cascada?: boolean
}

/** Fila de `GET /membresias/metas`: meta de horas de una membresía recortada al mes. */
export interface MetaMembresia {
  persona_id: string
  squad: string
  squad_id: string
  desde_efectivo: string
  hasta_efectivo: string
  dias_habiles: number
  horas_meta: number
}

/** Respuesta de `PATCH /membresias/{id}/cerrar`. */
export interface RespuestaCierreMembresia {
  membresia: Membresia
  /** La persona se queda sin ningún squad vigente a la fecha de efecto. */
  ultimo_squad: boolean
  efecto: string
}

export interface RespuestaEliminacionMembresia {
  eliminada: boolean
  squads: string[]
  /** La persona quedó sin ninguna membresía de squad. */
  ultimo_squad: boolean
}

export interface Categoria {
  id: string
  nombre: string
  color: string
  orden: number
}

export interface EndpointAdmin {
  id: string
  modulo: string
  metodo: string
  ruta: string
  descripcion: string
  parametros: string
  cuerpo: string
  permisos: string
  activo: boolean
}

/** Parameter object crudo de OpenAPI (path/query/header), tal como lo sirve `app.openapi()`. */
export interface ParametroEndpoint {
  name: string
  in: string
  required?: boolean
  schema?: Record<string, unknown>
  description?: string
}

/**
 * Una operación real de `/api/*`, tal como la sirve `GET /api/admin/endpoints/catalogo`
 * (F4.1, ADR-0008): se deriva en caliente de `app.openapi()`, no puede desincronizarse.
 */
export interface EndpointCatalogo {
  metodo: string
  ruta: string
  operation_id: string | null
  modulo: string
  resumen: string | null
  parametros: ParametroEndpoint[]
  /** `requestBody` crudo de OpenAPI (puede traer `$ref` sin resolver); null si no aplica. */
  esquema_de_cuerpo: Record<string, unknown> | null
  permiso: string | null
  requiere_aplicacion: boolean
  riesgo: 'seguro' | 'mutante' | 'destructivo'
  enriquecimiento: EndpointAdmin | null
}

export interface Proyecto {
  id: string
  nombre: string
  estado: string
  requerimiento_id: string | null
}

export interface Asignacion {
  id: string
  persona_id: string
  categoria_id: string
  total_porcentaje: number
  estado: string
  prioridad?: boolean
  /** 'YYYY-MM-DD' desde cuándo cuenta la asignación; vacío/null = desde siempre. */
  fecha_inicio?: string | null
  proyectos: Proyecto[]
}

export interface Capacidad {
  id: string
  scope: string
  persona_id: string | null
  squad_id: string | null
  mes: string
  horas_disponibles: number
  personas: number
  notas?: string | null
}

export interface PlanAccion {
  id: string
  titulo: string
  descripcion: string | null
  responsable_id: string | null
  fecha_limite: string | null
  estado: string
  creado_en?: string
  actualizado_en?: string
}

export interface BacklogFuturo {
  id: string
  nombre_iniciativa: string
  tipo_demanda: string | null
  squad_id: string
  horas_aproximadas: number
  fecha_tentativa_inicio: string | null
  estado: string
  volvio_acta: boolean
  acta_id: string | null
  responsable_id: string | null
}

// --- Transversal ---

export interface EventoBitacora {
  id: string
  entidad_tipo: string
  entidad_id: string
  accion: string
  descripcion: string
  autor: string | null
  creado_en: string
}

export interface FilaEquipo {
  persona: string
  rol: string
  activo: boolean
  asignaciones: number
  proyectos: number
  carga: number
}

export interface ItemRoadmap {
  persona_id: string
  proyecto: string
  estado: string
  fecha_inicio: string | null
  fecha_fin: string | null
  sprints: number
  requerimiento_id: string | null
}

// --- Configuración / Estimaciones / Azure DevOps ---

export interface Configuracion {
  id: string
  aplicacion_id?: string
  clave: string
  valor: string
  grupo: string
  es_base: boolean
}

export interface FilaEstimacion {
  numero: number | null
  epica_feature: string | null
  historia_usuario: string | null
  tipo_tarea: string | null
  sprint: number | null
  id_epm: string | null
  id_hitss: string | null
  actividad: string | null
  complejidad: string | null
  horas_estimadas: number
  mejor_caso: number
  peor_caso: number
  promedio: number
  metodologia_10: number
  horas_totales: number
  created_task_hitss?: number | null
  created_task_epm?: number | null
  created_hu_hitss?: number | null
}

export interface Estimacion {
  id: string
  requerimiento_id: string | null
  titulo: string | null
  cliente: string | null
  iniciativa: string | null
  created_feature_hitss?: number | null
  fecha_estimacion: string | null
  archivo: string | null
  total_filas: number
  total_horas: number
  total_horas_estimadas: number
  total_mejor_caso: number
  total_peor_caso: number
  total_promedio: number
  total_horas_finales: number
  subido_en: string | null
  filas: FilaEstimacion[]
}

interface SummaryEntry {
  count: number
  estimated: number
  best: number
  worst: number
  average: number
  total: number
}

interface ComplexitySummary {
  count: number
  estimated: number
  average: number
  total: number
}

export interface EstimacionConResumen {
  exists: boolean
  estimacion: Estimacion | null
  summary: {
    byType: Record<string, SummaryEntry>
    bySprint: Record<string, SummaryEntry>
    byComplexity: Record<string, ComplexitySummary>
  } | null
}

export interface AzdoProyecto {
  id: string
  nombre: string
  estado: string | null
}

export interface AzdoIteracion {
  nombre: string
  path: string
}

export interface RespuestaIteracionesPermitidasAzure {
  proyecto: string
  iteraciones: string[]
}

export interface TipoWorkItemAzure {
  nombre: string
  referencia: string
  descripcion: string | null
  color: string | null
  icono: string | null
}

export interface TipoWorkItemAzureConfig {
  nombre: string
  color?: string | null
}

export interface RespuestaTiposConfigAzure {
  disponibles: TipoWorkItemAzureConfig[]
  activos: string[]
  cacheado?: boolean
  aviso?: string | null
}

export interface NivelJerarquiaAzure {
  nombre: string
  rango: number
  tipos: string[]
}

export interface NodoEsquemaAzure {
  azdo_id: number
  tipo: string
  titulo: string
  contexto: boolean
  estado: string | null
  asignado_a: string | null
  area_path: string | null
  iteration_path: string | null
  tags: string | null
  original_estimate: number | null
  completed_work: number | null
  remaining_work: number | null
  url: string
  parent_id: number | null
  /** Hijos directos que cumplen los filtros y no vinieron en la respuesta. */
  hijos_pendientes?: number
  hijos: NodoEsquemaAzure[]
}

export type OrigenEsquemaAzure = 'sincronizado' | 'vivo'

export interface RespuestaEsquemaAzure {
  proyecto: string
  total: number
  truncado: boolean
  /** Work items que cumplen los filtros (puede faltar en backends antiguos). */
  total_coincidentes?: number
  limite?: number
  tipos_consultados: string[]
  iteraciones_aplicadas: string[]
  filtrado_por_squad: boolean
  nodos: NodoEsquemaAzure[]
  origen: OrigenEsquemaAzure
  ultima_sync: string | null
  sin_sincronizar: boolean
}

export interface RespuestaHijosEsquemaAzure {
  padre_id: number
  total: number
  truncado: boolean
  siguiente_offset: number | null
  nodos: NodoEsquemaAzure[]
}

export interface RespuestaSyncEsquemaAzure {
  estado: 'en_curso'
  proyecto: string
  iniciado_en: string
}

export type EstadoSyncEsquemaAzure = 'nunca' | 'en_curso' | 'success' | 'error'

export interface RespuestaEstadoSyncEsquemaAzure {
  estado: EstadoSyncEsquemaAzure
  proyecto: string
  work_items: number
  particiones_completadas: number
  particiones_totales: number
  iniciado_en: string | null
  finalizado_en: string | null
  error: string | null
}

export interface RespuestaTiposAzure {
  proyecto: string
  tipos: TipoWorkItemAzure[]
  jerarquia: NivelJerarquiaAzure[]
  activos?: string[]
}

export interface PersonaConfigAzure {
  id: string
  nombre: string
  email: string | null
  tiene_config: boolean
  org_url: string | null
  default_project: string | null
}

export interface RespuestaPersonasConfigAzure {
  puede_elegir_cualquiera: boolean
  persona_propia_id: string | null
  personas: PersonaConfigAzure[]
}
