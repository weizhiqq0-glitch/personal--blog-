import {createContext,useContext} from 'react';
export const SceneContext=createContext(null);
export function useScene(){const value=useContext(SceneContext);if(!value)throw Error('SceneProvider is required');return value;}
