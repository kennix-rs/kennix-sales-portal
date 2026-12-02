import '@testing-library/jest-dom'
import { configure } from '@testing-library/react'

// Slow machines take more than the default second to render a page; findBy* waits up to 10 s.
configure({ asyncUtilTimeout: 10000 })
