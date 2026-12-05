import type {NativeRouteProps} from './registry';
import {Reading,Section} from './Reading';
import './reading.css';
export default function Privacy({content}:NativeRouteProps){return <Reading content={content}>{content.sections.map(s=><Section key={s.id} s={s}/>)}</Reading>}
