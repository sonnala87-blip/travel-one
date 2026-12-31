/** 먹색 머리(2안 '여행지의 첫 장') 안에서 버튼·아이콘이 쓸 글자색. 없으면 평소 색. */
import { createContext, useContext } from 'react';

export const HeadInk = createContext<string | undefined>(undefined);
export const useHeadInk = () => useContext(HeadInk);
