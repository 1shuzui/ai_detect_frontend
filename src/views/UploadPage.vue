<template>
  <div class="upload-page">
    <a-card class="upload-card">
      <template #title>
        <div class="card-title">
          <UploadOutlined class="title-icon" />
          <span>上传图片进行智能检测</span>
        </div>
      </template>
      
      <p class="description">
        支持 JPG、PNG、BMP 格式图片，单张图片最大 10MB，可同时上传多张图片进行批量盲测。
      </p>
      
      <a-upload-dragger
        v-model:file-list="fileList"
        name="file"
        :multiple="true"
        :before-upload="beforeUpload"
        :show-upload-list="false"
        accept=".jpg,.jpeg,.png,.bmp,.webp"
        class="upload-dragger"
      >
        <div v-if="selectedFiles.length === 0" class="upload-placeholder">
          <p class="upload-icon">
            <InboxOutlined />
          </p>
          <p class="upload-text">点击或拖拽图片到此区域上传</p>
          <p class="upload-hint">自动识别篡改区域，支持批量高并发检测</p>
        </div>
        
        <div v-else class="upload-placeholder upload-more">
          <PlusOutlined class="add-icon" />
          <span>继续添加图片</span>
        </div>
      </a-upload-dragger>
      
      <div v-if="selectedFiles.length > 0" class="file-list">
        <div class="file-list-header">
          <span>已挂载 {{ selectedFiles.length }} 张待测图片</span>
          <a-button type="link" danger size="small" @click="clearAllFiles">
            <DeleteOutlined /> 清空全部
          </a-button>
        </div>
        
        <div class="file-grid">
          <div 
            v-for="(file, index) in selectedFiles" 
            :key="file.uid"
            class="file-item"
          >
            <img :src="file.preview" alt="预览" class="file-thumb" />
            <div class="file-item-info">
              <span class="file-name" :title="file.name">{{ file.name }}</span>
              <span class="file-size">{{ formatFileSize(file.size) }}</span>
            </div>
            <a-button 
              type="text" 
              danger 
              size="small" 
              class="file-remove"
              @click="removeFile(index)"
            >
              <CloseOutlined />
            </a-button>
          </div>
        </div>
      </div>
      
      <div class="action-bar">
        <a-button 
          type="primary" 
          size="large" 
          :disabled="selectedFiles.length === 0"
          :loading="uploading"
          @click="handleUpload"
        >
          <template #icon><CloudUploadOutlined /></template>
          {{ selectedFiles.length > 1 ? `启动批量检测 (${selectedFiles.length}张)` : '启动智能检测' }}
        </a-button>
      </div>
    </a-card>
    
    <a-card class="recent-card" title="最近检测流水">
      <a-empty v-if="recentRecords.length === 0" description="暂无历史检测记录" />
      <a-list v-else :data-source="recentRecords" size="small">
        <template #renderItem="{ item }">
          <a-list-item>
            <a-list-item-meta>
              <template #avatar>
                <a-avatar :src="item.thumbnail" shape="square" :size="48" />
              </template>
              <template #title>
                <a @click="viewResult(item.taskId)">{{ item.fileName }}</a>
              </template>
              <template #description>
                {{ formatTime(item.createdAt) }}
              </template>
            </a-list-item-meta>
            <template #actions>
              <a-tag :color="getStatusColor(item.status)">
                {{ getStatusText(item.status) }}
              </a-tag>
            </template>
          </a-list-item>
        </template>
      </a-list>
    </a-card>
    
    <a-modal
      v-model:open="batchModalVisible"
      title="AI 引擎推理进度 (WebSocket 通信中)"
      :footer="null"
      :closable="!uploading"
      :maskClosable="false"
    >
      <div class="batch-progress">
        <a-progress 
          :percent="Math.round((uploadedCount / selectedFiles.length) * 100)" 
          :status="uploading ? 'active' : 'success'"
          stroke-color="#1890ff"
        />
        <p class="batch-status">
          已完成 {{ uploadedCount }} / {{ selectedFiles.length }} 帧推理
        </p>
        
        <a-list :data-source="uploadResults" size="small" class="batch-results">
          <template #renderItem="{ item }">
            <a-list-item>
              <span>{{ item.fileName }}</span>
              <template #actions>
                <a-tag v-if="item.success" color="success">探测到 {{ item.regions }} 个特征区</a-tag>
                <a-tag v-else color="error">识别阻断</a-tag>
              </template>
            </a-list-item>
          </template>
        </a-list>
        
        <div v-if="!uploading && uploadResults.length > 0" class="batch-actions">
          <a-button type="primary" @click="viewBatchResults">
            进入可视分析面板
          </a-button>
        </div>
      </div>
    </a-modal>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import {
  UploadOutlined,
  InboxOutlined,
  PlusOutlined,
  DeleteOutlined,
  CloseOutlined,
  CloudUploadOutlined
} from '@ant-design/icons-vue'

// 引入重构后的防腐层 API
import { submitDetectionTask, createDetectionWebSocket, getRecentRecords } from '@/api/detection'

const router = useRouter()

// ===== 视图状态机 =====
const fileList = ref([])
const selectedFiles = ref([])
const uploading = ref(false)
const recentRecords = ref([])
const batchModalVisible = ref(false)
const uploadedCount = ref(0)
const uploadResults = ref([])

const SUPPORTED_TYPES = ['image/jpeg', 'image/png', 'image/bmp', 'image/webp']

// ===== 资源调度方法 =====

const beforeUpload = (file) => {
  if (!SUPPORTED_TYPES.includes(file.type)) {
    message.error(`${file.name} 格式非法，已拦截`)
    return false
  }
  if (file.size / 1024 / 1024 > 10) {
    message.error(`${file.name} 尺寸超限，已拦截`)
    return false
  }
  const isDuplicate = selectedFiles.value.some(f => f.name === file.name && f.size === file.size)
  if (isDuplicate) {
    message.warning(`阻止重复挂载：${file.name}`)
    return false
  }
  
  selectedFiles.value.push({
    uid: file.uid || Date.now() + Math.random(),
    file: file,
    name: file.name,
    size: file.size,
    preview: URL.createObjectURL(file)
  })
  
  return false // 阻断默认直传，交由系统统一调度
}

const removeFile = (index) => {
  URL.revokeObjectURL(selectedFiles.value[index].preview)
  selectedFiles.value.splice(index, 1)
}

const clearAllFiles = () => {
  selectedFiles.value.forEach(f => URL.revokeObjectURL(f.preview))
  selectedFiles.value = []
  fileList.value = []
}

const formatFileSize = (bytes) => {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / 1024 / 1024).toFixed(1) + ' MB'
}

// ===== 核心业务编排：异步任务与 WebSocket 隧道 =====

// 1. 在状态机中新增一个当前任务 ID 的持久化追踪器
const currentTaskId = ref(null) 

// 2. 修改 handleUpload 函数
const handleUpload = async () => {
  if (selectedFiles.value.length === 0) return
  
  uploading.value = true
  batchModalVisible.value = true
  uploadedCount.value = 0
  uploadResults.value = []
  
  const rawFiles = selectedFiles.value.map(item => item.file)
  
  try {
    // 关键：在这一步就拿到 taskId，并立即存入 currentTaskId
    const taskInfo = await submitDetectionTask(rawFiles)
    currentTaskId.value = taskInfo.taskId 
    
    console.log("🚀 任务下发成功，ID 已锁定:", currentTaskId.value)

    createDetectionWebSocket(taskInfo.websocketUrl, {
      onProgress: (payload) => {
        const [current] = payload.progress.split('/')
        uploadedCount.value = parseInt(current, 10)
        
        uploadResults.value.push({
          fileName: payload.latest_result.filename,
          // 这里的 taskId 统一使用我们刚刚锁定的 ID
          taskId: currentTaskId.value, 
          success: payload.latest_result.status === 'success',
          regions: payload.latest_result.regions_checked || 0,
          error: payload.latest_result.message
        })
      },
      onCompleted: () => {
        uploading.value = false
        message.success('AI 视觉核验流水线执行完毕')
      },
      onError: () => {
        uploading.value = false
        message.error('流媒体隧道断开，请检查网络状态')
      }
    })
  } catch (error) {
    uploading.value = false
    message.error('任务下发失败')
  }
}
try {
    const taskInfo = await submitDetectionTask(rawFiles)
    // 关键：立即锁死 ID，不要等 WebSocket
    currentTaskId.value = taskInfo.taskId
    
    createDetectionWebSocket(taskInfo.websocketUrl, {
      onCompleted: () => {
        message.success('检测完成')
      }
    })
  } catch (e) {
    message.error('上传失败')
  }
}

const viewBatchResults = () => {
  if (currentTaskId.value) {
    router.push(`/result/${currentTaskId.value}`)
  } else {
    message.warning('任务尚未初始化')
  }
}

// ===== 页面路由与生命周期 =====

// 3. 修改跳转函数，增加防错判断
const viewBatchResults = () => {
  batchModalVisible.value = false
  if (currentTaskId.value && currentTaskId.value !== 'undefined') {
    router.push(`/result/${currentTaskId.value}`)
  } else {
    message.error('致命错误：未获取到有效的任务 ID，无法查看结果')
    console.error("Current Task ID is missing:", currentTaskId.value)
  }
}

const formatTime = (timestamp) => new Date(timestamp).toLocaleString('zh-CN')

const getStatusColor = (status) => {
  const map = { pending: 'default', uploading: 'processing', detecting: 'processing', completed: 'success', failed: 'error' }
  return map[status] || 'default'
}

const getStatusText = (status) => {
  const map = { pending: '队列中', uploading: '注入中', detecting: '推理中', completed: '核验通过', failed: '阻断' }
  return map[status] || status
}

const viewResult = (taskId) => router.push(`/result/${taskId}`)

onMounted(async () => {
  try {
    recentRecords.value = await getRecentRecords()
  } catch (error) {
    console.warn('历史流水挂载失败', error)
  }
})
</script>

<style scoped>
/* 保持原有的企业级响应式布局样式 */
.upload-page {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 24px;
}

@media (max-width: 992px) {
  .upload-page {
    grid-template-columns: 1fr;
  }
}

.upload-card {
  height: fit-content;
}

.card-title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.title-icon {
  color: var(--primary-color, #1890ff);
}

.description {
  color: var(--text-secondary, rgba(0,0,0,0.45));
  margin-bottom: 20px;
}

.upload-dragger {
  margin-bottom: 16px;
}

.upload-placeholder {
  padding: 40px 20px;
}

.upload-more {
  padding: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--primary-color, #1890ff);
}

.add-icon {
  font-size: 20px;
}

.upload-icon {
  font-size: 48px;
  color: var(--primary-color, #1890ff);
  margin-bottom: 16px;
}

.upload-text {
  font-size: 16px;
  color: var(--text-color, rgba(0,0,0,0.85));
}

.upload-hint {
  font-size: 14px;
  color: var(--text-secondary, rgba(0,0,0,0.45));
}

.file-list {
  margin-bottom: 16px;
}

.file-list-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  padding: 0 4px;
}

.file-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 12px;
}

.file-item {
  position: relative;
  border: 1px solid #e8e8e8;
  border-radius: 6px;
  overflow: hidden;
  transition: all 0.3s;
}

.file-item:hover {
  border-color: var(--primary-color, #1890ff);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.file-thumb {
  width: 100%;
  height: 100px;
  object-fit: cover;
}

.file-item-info {
  padding: 8px;
  background: #fafafa;
}

.file-name {
  display: block;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-size {
  font-size: 11px;
  color: #999;
}

.file-remove {
  position: absolute;
  top: 4px;
  right: 4px;
  background: rgba(0, 0, 0, 0.5);
  color: #fff;
  border-radius: 50%;
  width: 24px;
  height: 24px;
  padding: 0;
  opacity: 0;
  transition: opacity 0.3s;
}

.file-item:hover .file-remove {
  opacity: 1;
}

.file-remove:hover {
  background: #ff4d4f;
  color: #fff;
}

.action-bar {
  text-align: center;
  padding-top: 8px;
}

.recent-card {
  height: fit-content;
}

.batch-progress {
  text-align: center;
}

.batch-status {
  margin: 16px 0;
  color: var(--text-secondary, rgba(0,0,0,0.45));
  font-weight: bold;
}

.batch-results {
  max-height: 200px;
  overflow-y: auto;
  margin: 16px 0;
  text-align: left;
  border: 1px solid #f0f0f0;
  border-radius: 4px;
}

.batch-actions {
  margin-top: 16px;
}
</style>