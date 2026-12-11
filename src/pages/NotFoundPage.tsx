import { useNavigate } from 'react-router-dom'
import { ErrorRecoveryScreen } from '@/components/errors/ErrorRecoveryScreen'

export function NotFoundPage() {
  const navigate = useNavigate()

  return (
    <ErrorRecoveryScreen
      kind="not-found"
      onPrimary={() => navigate('/', { replace: true })}
    />
  )
}
