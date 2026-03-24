/**
 * 图像鉴伪核心服务 API 通信层
 */
import axios from 'axios'

const apiClient = axios.create({
  baseURL: 'http://127.0.0.1:7000/api/v1', // 确保指向 7000
  timeout: 10000
})

export async function submitDetectionTask(files) {
  const formData = new FormData()
  files.forEach(file => formData.append('files', file))
  
  const response = await apiClient.post('/detection/async-batch', formData)
  // 核心：强制修正后端可能传错的 8000 端口为 7000
  const fixedWsUrl = response.data.websocket_url.replace(':8000', ':7000')
  return {
    taskId: response.data.task_id,
    websocketUrl: fixedWsUrl
  }
}

export async function getTaskResult(taskId) {
  // 防御性拦截
  if (!taskId || taskId === 'undefined') {
    return Promise.reject('Invalid Task ID')
  }
  const response = await apiClient.get(`/detection/result/${taskId}`)
  return response.data
}

/**
 * 建立 WebSocket 状态推流隧道
 */
export function createDetectionWebSocket(url, handlers) {
  const ws = new WebSocket(url)
  
  ws.onmessage = (event) => {
    const data = JSON.parse(event.data)
    if (data.event === 'progress' && handlers.onProgress) {
      handlers.onProgress(data)
    } else if (data.event === 'completed' && handlers.onCompleted) {
      handlers.onCompleted(data)
    }
  }
  
  ws.onerror = (error) => {
    if (handlers.onError) handlers.onError(error)
  }
  
  return ws
}

export async function getRecentRecords() {
  return [] // 桩函数，防腐隔离
}


/**
 * ===================================================================
 * 遗留路由保护桩 (Legacy Route Stubs)
 * 作用：防止 ResultPage, AdminPage 等其他视图组件因找不到 import 而白屏崩溃。
 * 后续待后端对应的 GET 接口开发完毕后，可逐步替换为真实的 axios 请求。
 * ===================================================================
 */

export async function getTaskResult(taskId) {
  // 物理拦截
  if (!taskId || taskId === 'undefined') {
    return Promise.reject(new Error('Task ID is required'));
  }
  
  try {
    const response = await apiClient.get(`/detection/result/${taskId}`);

    // 优先使用后端返回的物理落盘路径
    // 如果 response.originalImage 是空的，则说明后端落盘失败或路径配置不对
    return {
      ...response,
      originalImage: response.originalImage || '', 
      resultImage: response.resultImage || '',
      boxes: response.boxes || []
    }
  } catch (error) {
    console.error(`❌ 获取任务结果失败: ${taskId}`, error);
    return { taskId, status: 'failed', boxes: [] }
  }
}


export async function getTaskStatus(taskId) { 
  return { status: 'completed' } 
}

export async function getRecordList(params) { 
  return { total: 0, list: [] } 
}

export async function deleteRecordById(taskId) { 
  return true 
}

export async function getStats() { 
  return { total: 0, tampered: 0, clean: 0 } 
}

export async function getOperators() { 
  return [] 
}

export async function getReviewList(params) { 
  return { total: 0, list: [] } 
}

export async function submitReviewResult(taskId, data) { 
  return true 
}

export async function getSampledRecords(rate) { 
  return [] 
}

export async function saveSampleLabelApi(taskId, label) { 
  return true 
}