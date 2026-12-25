import React, { createContext, useContext } from 'react'

// The site-wide categories, supplied by the page renderer so any form can offer them.
const SiteCategoriesContext = createContext([])
export const SiteCategoriesProvider = ({ categories, children }) =>
  <SiteCategoriesContext.Provider value={categories ?? []}>{children}</SiteCategoriesContext.Provider>
export const useSiteCategories = () => useContext(SiteCategoriesContext)
